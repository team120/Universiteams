import { HttpStatus } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Comment } from '../comment/comment.entity';
import {
  Enrollment,
  ProjectRole,
  RequestState,
} from '../enrollment/enrollment.entity';
import { Project } from '../project/project.entity';
import { UserSystemRole } from '../user/user.entity';
import { DbException } from '../utils/exceptions/exceptions';
import { SerializationModule } from '../utils/serialization/serialization.module';
import { Post } from './post.entity';
import { PostService } from './post.service';

describe('PostService', () => {
  let service: PostService;
  const currentUser = {
    id: 1,
    user: 'Juan Rizzo',
    email: 'user1@example.com',
    isEmailVerified: true,
    systemRole: UserSystemRole.USER,
  };
  const author = { id: 1, firstName: 'Juan', lastName: 'Rizzo' };
  const creationDate = new Date('2024-03-04T13:00:00Z');

  const postRepositoryMock = {
    findAndCount: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn((post: Partial<Post>) => post),
    save: jest.fn(),
    delete: jest.fn(),
  };
  const projectRepositoryMock = { findOne: jest.fn() };
  const commentCountsMock = jest.fn();
  const commentQueryBuilderMock = {
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    getRawMany: commentCountsMock,
  };
  const commentRepositoryMock = {
    createQueryBuilder: jest.fn(() => commentQueryBuilderMock),
  };
  const enrollmentRepositoryMock = { findOne: jest.fn(), find: jest.fn() };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PostService,
        { provide: getRepositoryToken(Post), useValue: postRepositoryMock },
        {
          provide: getRepositoryToken(Comment),
          useValue: commentRepositoryMock,
        },
        {
          provide: getRepositoryToken(Project),
          useValue: projectRepositoryMock,
        },
        {
          provide: getRepositoryToken(Enrollment),
          useValue: enrollmentRepositoryMock,
        },
        {
          provide: PinoLogger,
          useValue: { debug: jest.fn(), setContext: jest.fn() },
        },
      ],
      imports: [SerializationModule],
    }).compile();

    service = module.get<PostService>(PostService);
    projectRepositoryMock.findOne.mockResolvedValue({ id: 1 });
    postRepositoryMock.delete.mockResolvedValue({ affected: 1 });
  });

  afterEach(() => {
    [
      ...Object.values(postRepositoryMock),
      ...Object.values(projectRepositoryMock),
      ...Object.values(enrollmentRepositoryMock),
    ].forEach((mock) => mock.mockClear());
    postRepositoryMock.findAndCount.mockReset();
    postRepositoryMock.findOne.mockReset();
    postRepositoryMock.save.mockReset();
    postRepositoryMock.delete.mockReset();
    projectRepositoryMock.findOne.mockReset();
    enrollmentRepositoryMock.findOne.mockReset();
    enrollmentRepositoryMock.find.mockReset();
    commentCountsMock.mockReset();
    commentQueryBuilderMock.where.mockClear();
    commentRepositoryMock.createQueryBuilder.mockClear();
  });

  describe('find', () => {
    it('should return the page with each author role, comment count and the total count', async () => {
      const otherAuthor = { id: 5, firstName: 'Ana', lastName: 'Paz' };
      postRepositoryMock.findAndCount.mockResolvedValue([
        [
          { id: 3, body: 'Tercero', creationDate, author },
          { id: 2, body: 'Segundo', creationDate, author: otherAuthor },
        ],
        12,
      ]);
      enrollmentRepositoryMock.find.mockResolvedValue([
        { id: 1, role: ProjectRole.Leader, user: { id: 1 } },
      ]);
      // Postgres returns COUNT as a string; a post without comments has no row
      commentCountsMock.mockResolvedValue([{ postId: 3, count: '2' }]);

      const result = await service.find(1, { offset: 10, limit: 2 });

      expect(postRepositoryMock.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { project: { id: 1 } },
          withDeleted: true,
          order: { creationDate: 'DESC', id: 'DESC' },
          skip: 10,
          take: 2,
        }),
      );
      expect(enrollmentRepositoryMock.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            requestState: RequestState.Accepted,
          }),
        }),
      );
      expect(commentQueryBuilderMock.where).toHaveBeenCalledWith(
        expect.any(String),
        { postIds: [3, 2] },
      );
      expect(result.postCount).toBe(12);
      expect(result.posts).toEqual([
        {
          id: 3,
          body: 'Tercero',
          creationDate,
          author: { ...author, projectRole: ProjectRole.Leader },
          commentCount: 2,
        },
        {
          id: 2,
          body: 'Segundo',
          creationDate,
          author: { ...otherAuthor, projectRole: null },
          commentCount: 0,
        },
      ]);
    });

    it('should default to the first 10 posts', async () => {
      postRepositoryMock.findAndCount.mockResolvedValue([[], 0]);

      const result = await service.find(1, {});

      expect(postRepositoryMock.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: 10 }),
      );
      expect(enrollmentRepositoryMock.find).not.toHaveBeenCalled();
      expect(commentRepositoryMock.createQueryBuilder).not.toHaveBeenCalled();
      expect(result).toEqual({ posts: [], postCount: 0 });
    });

    it('should answer 404 when the project is not found', async () => {
      projectRepositoryMock.findOne.mockResolvedValue(null);

      await expect(service.find(1, {})).rejects.toMatchObject({
        status: HttpStatus.NOT_FOUND,
        response: 'El ID no coincide con ningún proyecto',
      });
      expect(postRepositoryMock.findAndCount).not.toHaveBeenCalled();
    });

    it('should wrap a database error', async () => {
      postRepositoryMock.findAndCount.mockRejectedValue(new Error('db down'));

      await expect(service.find(1, {})).rejects.toBeInstanceOf(DbException);
    });
  });

  describe('create', () => {
    it("should save the post and return it with the author's role", async () => {
      enrollmentRepositoryMock.findOne.mockResolvedValue({
        id: 1,
        role: ProjectRole.Member,
      });
      postRepositoryMock.save.mockResolvedValue({ id: 7 });
      postRepositoryMock.findOne.mockResolvedValue({
        id: 7,
        body: 'Hola',
        creationDate,
        author,
      });

      const result = await service.create(1, { body: 'Hola' }, currentUser);

      expect(enrollmentRepositoryMock.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            project: { id: 1 },
            user: { id: 1 },
            requestState: RequestState.Accepted,
          },
        }),
      );
      expect(postRepositoryMock.save).toHaveBeenCalledWith({
        body: 'Hola',
        project: { id: 1 },
        author: { id: 1 },
      });
      expect(result).toEqual({
        id: 7,
        body: 'Hola',
        creationDate,
        author: { ...author, projectRole: ProjectRole.Member },
        commentCount: 0,
      });
    });

    it('should answer 403 to a user who is not a member', async () => {
      enrollmentRepositoryMock.findOne.mockResolvedValue(null);

      await expect(
        service.create(1, { body: 'Hola' }, currentUser),
      ).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
        response: 'Acceso denegado',
      });
      expect(postRepositoryMock.save).not.toHaveBeenCalled();
    });

    it('should answer 404 when the project is not found', async () => {
      projectRepositoryMock.findOne.mockResolvedValue(null);

      await expect(
        service.create(1, { body: 'Hola' }, currentUser),
      ).rejects.toMatchObject({ status: HttpStatus.NOT_FOUND });
      expect(postRepositoryMock.save).not.toHaveBeenCalled();
    });
  });

  describe('delete', () => {
    const postNotFound = {
      status: HttpStatus.NOT_FOUND,
      response: 'Publicación no encontrada',
    };

    it('should let the author delete their post without checking roles', async () => {
      postRepositoryMock.findOne.mockResolvedValue({ id: 7, author });

      await service.delete(1, 7, currentUser);

      expect(postRepositoryMock.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 7, project: { id: 1 } },
          withDeleted: true,
        }),
      );
      expect(enrollmentRepositoryMock.findOne).not.toHaveBeenCalled();
      expect(postRepositoryMock.delete).toHaveBeenCalledWith({ id: 7 });
    });

    it.each([ProjectRole.Leader, ProjectRole.Admin])(
      "should let a member with the %s role delete another member's post",
      async (role) => {
        postRepositoryMock.findOne.mockResolvedValue({
          id: 7,
          author: { id: 5 },
        });
        enrollmentRepositoryMock.findOne.mockResolvedValue({ id: 2, role });

        await service.delete(1, 7, currentUser);

        expect(postRepositoryMock.delete).toHaveBeenCalledWith({ id: 7 });
      },
    );

    it.each([
      ['a member who is not the author', { id: 2, role: ProjectRole.Member }],
      ['a non-member', null],
    ])('should answer 403 to %s', async (_case, enrollment) => {
      postRepositoryMock.findOne.mockResolvedValue({
        id: 7,
        author: { id: 5 },
      });
      enrollmentRepositoryMock.findOne.mockResolvedValue(enrollment);

      await expect(service.delete(1, 7, currentUser)).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
      });
      expect(postRepositoryMock.delete).not.toHaveBeenCalled();
    });

    it('should answer 404 when the post is not in the project', async () => {
      postRepositoryMock.findOne.mockResolvedValue(null);

      await expect(service.delete(1, 7, currentUser)).rejects.toMatchObject(
        postNotFound,
      );
      expect(postRepositoryMock.delete).not.toHaveBeenCalled();
    });

    it('should answer 404 when the project is not found', async () => {
      projectRepositoryMock.findOne.mockResolvedValue(null);

      await expect(service.delete(1, 7, currentUser)).rejects.toMatchObject({
        status: HttpStatus.NOT_FOUND,
        response: 'El ID no coincide con ningún proyecto',
      });
      expect(postRepositoryMock.findOne).not.toHaveBeenCalled();
    });
  });
});
