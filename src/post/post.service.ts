import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { In, Repository } from 'typeorm';
import { CurrentUserWithoutTokens } from '../auth/dtos/current-user.dto';
import { Comment } from '../comment/comment.entity';
import {
  Enrollment,
  ProjectRole,
  RequestState,
} from '../enrollment/enrollment.entity';
import { Project } from '../project/project.entity';
import { projectNotFoundError } from '../project/project.service';
import {
  DbException,
  Forbidden,
  NotFound,
} from '../utils/exceptions/exceptions';
import { EntityMapperService } from '../utils/serialization/entity-mapper.service';
import { PostCreateDto } from './dtos/post.create.dto';
import { defaultPostsLimit, PostFindDto } from './dtos/post.find.dto';
import { PostShowDto, PostsResult } from './dtos/post.show.dto';
import { Post } from './post.entity';

export const postNotFoundMessage = 'Publicación no encontrada';

// A soft-deleted user keeps their posts, shown with their name. TypeORM leaves
// soft-deleted relations out of a find unless withDeleted is set, which would
// leave those posts without an author. withDeleted applies to the whole query
// (the post and every join), which is safe only while none of them has a soft
// delete besides the author.
const includeSoftDeleted = true;

const toDbException = (err: Error): never => {
  throw new DbException(err.message, err.stack);
};

@Injectable()
export class PostService {
  constructor(
    @InjectRepository(Post)
    private readonly postRepository: Repository<Post>,
    @InjectRepository(Comment)
    private readonly commentRepository: Repository<Comment>,
    @InjectRepository(Project)
    private readonly projectRepository: Repository<Project>,
    @InjectRepository(Enrollment)
    private readonly enrollmentRepository: Repository<Enrollment>,
    private readonly entityMapper: EntityMapperService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(PostService.name);
  }

  async find(projectId: number, options: PostFindDto): Promise<PostsResult> {
    await this.assertProjectExists(projectId);

    const [posts, postCount] = await this.postRepository
      .findAndCount({
        where: { project: { id: projectId } },
        relations: { author: true },
        withDeleted: includeSoftDeleted,
        select: {
          id: true,
          body: true,
          creationDate: true,
          author: { id: true, firstName: true, lastName: true },
        },
        // id breaks ties between posts created at the same instant, so pages
        // never repeat or skip a post
        order: { creationDate: 'DESC', id: 'DESC' },
        skip: options.offset ?? 0,
        take: options.limit ?? defaultPostsLimit,
      })
      .catch(toDbException);

    const roles = await this.findMemberRoles(
      projectId,
      posts.map((post) => post.author.id),
    );
    const commentCounts = await this.countComments(
      posts.map((post) => post.id),
    );

    return this.entityMapper.mapValue(PostsResult, {
      posts: posts.map((post) =>
        this.toShowDto(
          post,
          roles.get(post.author.id),
          commentCounts.get(post.id),
        ),
      ),
      postCount,
    });
  }

  async create(
    projectId: number,
    createDto: PostCreateDto,
    currentUser: CurrentUserWithoutTokens,
  ): Promise<PostShowDto> {
    this.logger.debug(`Create a post in project#${projectId}`);
    await this.assertProjectExists(projectId);

    const enrollment = await this.findMembership(projectId, currentUser.id);
    if (!enrollment)
      throw new Forbidden(
        `User#${currentUser.id} isn't a member of project#${projectId}`,
      );

    const saved = await this.postRepository
      .save(
        this.postRepository.create({
          body: createDto.body,
          project: { id: projectId },
          author: { id: currentUser.id },
        }),
      )
      .catch(toDbException);

    const post = await this.postRepository
      .findOne({
        where: { id: saved.id },
        relations: { author: true },
        withDeleted: includeSoftDeleted,
        select: {
          id: true,
          body: true,
          creationDate: true,
          author: { id: true, firstName: true, lastName: true },
        },
      })
      .catch(toDbException);

    this.logger.debug(`Post#${post.id} created in project#${projectId}`);
    return this.toShowDto(post, enrollment.role);
  }

  async delete(
    projectId: number,
    postId: number,
    currentUser: CurrentUserWithoutTokens,
  ): Promise<void> {
    this.logger.debug(`Delete post#${postId} of project#${projectId}`);
    await this.assertProjectExists(projectId);

    const post = await this.postRepository
      .findOne({
        where: { id: postId, project: { id: projectId } },
        relations: { author: true },
        withDeleted: includeSoftDeleted,
        select: { id: true, author: { id: true } },
      })
      .catch(toDbException);
    if (!post) throw new NotFound(postNotFoundMessage);

    // The author deletes their own post; the leader and admins delete any
    if (post.author.id !== currentUser.id) {
      const enrollment = await this.findMembership(projectId, currentUser.id);
      if (
        enrollment?.role !== ProjectRole.Leader &&
        enrollment?.role !== ProjectRole.Admin
      )
        throw new Forbidden(
          `User#${currentUser.id} can't delete post#${postId} of project#${projectId}`,
        );
    }

    await this.postRepository.delete({ id: postId }).catch(toDbException);
    this.logger.debug(`Post#${postId} deleted`);
  }

  // A soft-deleted project is not found either
  private async assertProjectExists(projectId: number) {
    const project = await this.projectRepository
      .findOne({ where: { id: projectId }, select: { id: true } })
      .catch(toDbException);
    if (!project) throw projectNotFoundError;
  }

  // A member is a user with an accepted enrollment, with any role
  private findMembership(
    projectId: number,
    userId: number,
  ): Promise<Enrollment | null> {
    return this.enrollmentRepository
      .findOne({
        where: {
          project: { id: projectId },
          user: { id: userId },
          requestState: RequestState.Accepted,
        },
        select: { id: true, role: true },
      })
      .catch(toDbException);
  }

  // Role of each user who is still a member of the project, by user id
  private async findMemberRoles(
    projectId: number,
    userIds: number[],
  ): Promise<Map<number, ProjectRole>> {
    if (userIds.length === 0) return new Map();

    const enrollments = await this.enrollmentRepository
      .find({
        where: {
          project: { id: projectId },
          user: { id: In(userIds) },
          requestState: RequestState.Accepted,
        },
        relations: { user: true },
        select: { id: true, role: true, user: { id: true } },
      })
      .catch(toDbException);

    return new Map(
      enrollments.map((enrollment) => [enrollment.user.id, enrollment.role]),
    );
  }

  // Number of comments of each post that has any, by post id
  private async countComments(postIds: number[]): Promise<Map<number, number>> {
    if (postIds.length === 0) return new Map();

    const counts = await this.commentRepository
      .createQueryBuilder('comment')
      .select('comment.postId', 'postId')
      .addSelect('COUNT(*)', 'count')
      .where('comment.postId IN (:...postIds)', { postIds })
      .groupBy('comment.postId')
      .getRawMany<{ postId: number; count: string }>()
      .catch(toDbException);

    return new Map(counts.map((row) => [row.postId, Number(row.count)]));
  }

  private toShowDto(
    post: Post,
    projectRole?: ProjectRole,
    commentCount = 0,
  ): PostShowDto {
    return this.entityMapper.mapValue(PostShowDto, {
      id: post.id,
      body: post.body,
      creationDate: post.creationDate,
      author: {
        id: post.author.id,
        firstName: post.author.firstName,
        lastName: post.author.lastName,
        projectRole: projectRole ?? null,
      },
      commentCount,
    });
  }
}
