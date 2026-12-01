import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { FindOptionsSelect, QueryFailedError, Repository } from 'typeorm';
import { CurrentUserWithoutTokens } from '../auth/dtos/current-user.dto';
import {
  Enrollment,
  ProjectRole,
  RequestState,
} from '../enrollment/enrollment.entity';
import { Post } from '../post/post.entity';
import { postNotFoundMessage } from '../post/post.service';
import { Project } from '../project/project.entity';
import { projectNotFoundError } from '../project/project.service';
import {
  DbException,
  Forbidden,
  NotFound,
  POSTGRES_FK_CONSTRAINT_ERROR,
} from '../utils/exceptions/exceptions';
import { EntityMapperService } from '../utils/serialization/entity-mapper.service';
import { Comment } from './comment.entity';
import { CommentCreateDto } from './dtos/comment.create.dto';
import { CommentShowDto, CommentsResult } from './dtos/comment.show.dto';

export const commentNotFoundMessage = 'Comentario no encontrado';

// A soft-deleted user keeps their comments, shown with their name. TypeORM
// leaves soft-deleted relations out of a find unless withDeleted is set.
// withDeleted applies to the whole query (the comment and every join), which
// is safe only while none of them has a soft delete besides the author.
const includeSoftDeleted = true;

const commentSelect: FindOptionsSelect<Comment> = {
  id: true,
  body: true,
  creationDate: true,
  author: { id: true, firstName: true, lastName: true },
};

const toDbException = (err: Error): never => {
  throw new DbException(err.message, err.stack);
};

// A comment insert fails this way when its post is deleted meanwhile
const isFkViolation = (err: Error): boolean =>
  err instanceof QueryFailedError &&
  err.driverError.code === POSTGRES_FK_CONSTRAINT_ERROR;

@Injectable()
export class CommentService {
  constructor(
    @InjectRepository(Comment)
    private readonly commentRepository: Repository<Comment>,
    @InjectRepository(Post)
    private readonly postRepository: Repository<Post>,
    @InjectRepository(Project)
    private readonly projectRepository: Repository<Project>,
    @InjectRepository(Enrollment)
    private readonly enrollmentRepository: Repository<Enrollment>,
    private readonly entityMapper: EntityMapperService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(CommentService.name);
  }

  // Every comment of the post, oldest first: a post has no pagination
  async find(projectId: number, postId: number): Promise<CommentsResult> {
    await this.assertPostExists(projectId, postId);

    const comments = await this.commentRepository
      .find({
        where: { post: { id: postId } },
        relations: { author: true },
        withDeleted: includeSoftDeleted,
        select: commentSelect,
        // id breaks ties between comments created at the same instant
        order: { creationDate: 'ASC', id: 'ASC' },
      })
      .catch(toDbException);

    return this.entityMapper.mapValue(CommentsResult, {
      comments: comments.map((comment) => this.toShowDto(comment)),
    });
  }

  async create(
    projectId: number,
    postId: number,
    createDto: CommentCreateDto,
    currentUser: CurrentUserWithoutTokens,
  ): Promise<CommentShowDto> {
    this.logger.debug(`Create a comment on post#${postId}`);
    await this.assertPostExists(projectId, postId);

    const enrollment = await this.findMembership(projectId, currentUser.id);
    if (!enrollment)
      throw new Forbidden(
        `User#${currentUser.id} isn't a member of project#${projectId}`,
      );

    const saved = await this.commentRepository
      .save(
        this.commentRepository.create({
          body: createDto.body,
          post: { id: postId },
          author: { id: currentUser.id },
        }),
      )
      .catch((err: Error) => {
        // The post was deleted after the check above
        if (isFkViolation(err)) throw new NotFound(postNotFoundMessage);
        return toDbException(err);
      });

    const comment = await this.commentRepository
      .findOne({
        where: { id: saved.id },
        relations: { author: true },
        withDeleted: includeSoftDeleted,
        select: commentSelect,
      })
      .catch(toDbException);
    // Deleting the post right after the insert cascades to the comment
    if (!comment) throw new NotFound(postNotFoundMessage);

    this.logger.debug(`Comment#${comment.id} created on post#${postId}`);
    return this.toShowDto(comment);
  }

  async delete(
    projectId: number,
    postId: number,
    commentId: number,
    currentUser: CurrentUserWithoutTokens,
  ): Promise<void> {
    this.logger.debug(`Delete comment#${commentId} of post#${postId}`);
    await this.assertPostExists(projectId, postId);

    const comment = await this.commentRepository
      .findOne({
        where: { id: commentId, post: { id: postId } },
        relations: { author: true },
        withDeleted: includeSoftDeleted,
        select: { id: true, author: { id: true } },
      })
      .catch(toDbException);
    if (!comment) throw new NotFound(commentNotFoundMessage);

    // The author deletes their own comment; the leader and admins delete any
    if (comment.author.id !== currentUser.id) {
      const enrollment = await this.findMembership(projectId, currentUser.id);
      if (
        enrollment?.role !== ProjectRole.Leader &&
        enrollment?.role !== ProjectRole.Admin
      )
        throw new Forbidden(
          `User#${currentUser.id} can't delete comment#${commentId} of post#${postId}`,
        );
    }

    await this.commentRepository.delete({ id: commentId }).catch(toDbException);
    this.logger.debug(`Comment#${commentId} deleted`);
  }

  // A soft-deleted project is not found either, nor are its posts
  private async assertPostExists(projectId: number, postId: number) {
    const project = await this.projectRepository
      .findOne({ where: { id: projectId }, select: { id: true } })
      .catch(toDbException);
    if (!project) throw projectNotFoundError;

    const post = await this.postRepository
      .findOne({
        where: { id: postId, project: { id: projectId } },
        select: { id: true },
      })
      .catch(toDbException);
    if (!post) throw new NotFound(postNotFoundMessage);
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

  private toShowDto(comment: Comment): CommentShowDto {
    return this.entityMapper.mapValue(CommentShowDto, {
      id: comment.id,
      body: comment.body,
      creationDate: comment.creationDate,
      author: {
        id: comment.author.id,
        firstName: comment.author.firstName,
        lastName: comment.author.lastName,
      },
    });
  }
}
