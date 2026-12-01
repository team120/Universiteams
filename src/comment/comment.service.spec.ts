import { HttpStatus } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { QueryFailedError } from 'typeorm';
import {
  Enrollment,
  ProjectRole,
  RequestState,
} from '../enrollment/enrollment.entity';
import { Post } from '../post/post.entity';
import { Project } from '../project/project.entity';
import { UserSystemRole } from '../user/user.entity';
import {
  DbException,
  POSTGRES_FK_CONSTRAINT_ERROR,
} from '../utils/exceptions/exceptions';
import { SerializationModule } from '../utils/serialization/serialization.module';
import { Comment } from './comment.entity';
import { CommentService } from './comment.service';

describe('CommentService', () => {
  let service: CommentService;
  const currentUser = {
    id: 1,
    user: 'Juan Rizzo',
    email: 'user1@example.com',
    isEmailVerified: true,
    systemRole: UserSystemRole.USER,
  };
  const author = { id: 1, firstName: 'Juan', lastName: 'Rizzo' };
  const creationDate = new Date('2024-03-04T13:00:00Z');

  const projectNotFound = {
    status: HttpStatus.NOT_FOUND,
    response: 'El ID no coincide con ningún proyecto',
  };
  const postNotFound = {
    status: HttpStatus.NOT_FOUND,
    response: 'Publicación no encontrada',
  };
  const commentNotFound = {
    status: HttpStatus.NOT_FOUND,
    response: 'Comentario no encontrado',
  };

  const commentRepositoryMock = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn((comment: Partial<Comment>) => comment),
    save: jest.fn(),
    delete: jest.fn(),
  };
  const postRepositoryMock = { findOne: jest.fn() };
  const projectRepositoryMock = { findOne: jest.fn() };
  const enrollmentRepositoryMock = { findOne: jest.fn() };
  const allMocks = [
    commentRepositoryMock,
    postRepositoryMock,
    projectRepositoryMock,
    enrollmentRepositoryMock,
  ];

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CommentService,
        {
          provide: getRepositoryToken(Comment),
          useValue: commentRepositoryMock,
        },
        { provide: getRepositoryToken(Post), useValue: postRepositoryMock },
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

    service = module.get<CommentService>(CommentService);
    projectRepositoryMock.findOne.mockResolvedValue({ id: 1 });
    postRepositoryMock.findOne.mockResolvedValue({ id: 7 });
    commentRepositoryMock.delete.mockResolvedValue({ affected: 1 });
  });

  afterEach(() => {
    allMocks
      .flatMap((mock) => Object.values(mock))
      .forEach((mock) => mock.mockReset());
    commentRepositoryMock.create.mockImplementation(
      (comment: Partial<Comment>) => comment,
    );
  });

  // Every operation checks the project, then the post within it
  describe.each([
    ['find', () => service.find(1, 7)],
    ['create', () => service.create(1, 7, { body: 'Hola' }, currentUser)],
    ['delete', () => service.delete(1, 7, 3, currentUser)],
  ])('%s', (_name, call) => {
    it('should answer 404 when the project is not found', async () => {
      projectRepositoryMock.findOne.mockResolvedValue(null);

      await expect(call()).rejects.toMatchObject(projectNotFound);
      expect(postRepositoryMock.findOne).not.toHaveBeenCalled();
    });

    it('should answer 404 when the post is not in the project', async () => {
      postRepositoryMock.findOne.mockResolvedValue(null);

      await expect(call()).rejects.toMatchObject(postNotFound);
      expect(postRepositoryMock.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 7, project: { id: 1 } } }),
      );
      expect(commentRepositoryMock.find).not.toHaveBeenCalled();
      expect(commentRepositoryMock.save).not.toHaveBeenCalled();
      expect(commentRepositoryMock.delete).not.toHaveBeenCalled();
    });
  });

  describe('find', () => {
    it("should return the post's comments oldest first", async () => {
      commentRepositoryMock.find.mockResolvedValue([
        { id: 2, body: 'Primero', creationDate, author },
        { id: 3, body: 'Segundo', creationDate, author },
      ]);

      const result = await service.find(1, 7);

      expect(commentRepositoryMock.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { post: { id: 7 } },
          withDeleted: true,
          order: { creationDate: 'ASC', id: 'ASC' },
        }),
      );
      expect(result).toEqual({
        comments: [
          { id: 2, body: 'Primero', creationDate, author },
          { id: 3, body: 'Segundo', creationDate, author },
        ],
      });
    });

    it('should wrap a database error', async () => {
      commentRepositoryMock.find.mockRejectedValue(new Error('db down'));

      await expect(service.find(1, 7)).rejects.toBeInstanceOf(DbException);
    });
  });

  describe('create', () => {
    it('should save the comment and return it with its author', async () => {
      enrollmentRepositoryMock.findOne.mockResolvedValue({
        id: 1,
        role: ProjectRole.Member,
      });
      commentRepositoryMock.save.mockResolvedValue({ id: 9 });
      commentRepositoryMock.findOne.mockResolvedValue({
        id: 9,
        body: 'Hola',
        creationDate,
        author,
      });

      const result = await service.create(1, 7, { body: 'Hola' }, currentUser);

      expect(enrollmentRepositoryMock.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            project: { id: 1 },
            user: { id: 1 },
            requestState: RequestState.Accepted,
          },
        }),
      );
      expect(commentRepositoryMock.save).toHaveBeenCalledWith({
        body: 'Hola',
        post: { id: 7 },
        author: { id: 1 },
      });
      expect(result).toEqual({ id: 9, body: 'Hola', creationDate, author });
    });

    it('should answer 403 to a user who is not a member', async () => {
      enrollmentRepositoryMock.findOne.mockResolvedValue(null);

      await expect(
        service.create(1, 7, { body: 'Hola' }, currentUser),
      ).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
        response: 'Acceso denegado',
      });
      expect(commentRepositoryMock.save).not.toHaveBeenCalled();
    });

    it('should answer 404 when the post is deleted before the insert', async () => {
      enrollmentRepositoryMock.findOne.mockResolvedValue({
        id: 1,
        role: ProjectRole.Member,
      });
      commentRepositoryMock.save.mockRejectedValue(
        new QueryFailedError(
          'INSERT',
          [],
          Object.assign(new Error('fk'), {
            code: POSTGRES_FK_CONSTRAINT_ERROR,
          }),
        ),
      );

      await expect(
        service.create(1, 7, { body: 'Hola' }, currentUser),
      ).rejects.toMatchObject(postNotFound);
    });

    it('should answer 404 when the post is deleted right after the insert', async () => {
      enrollmentRepositoryMock.findOne.mockResolvedValue({
        id: 1,
        role: ProjectRole.Member,
      });
      commentRepositoryMock.save.mockResolvedValue({ id: 9 });
      // Deleting the post cascaded to the new comment
      commentRepositoryMock.findOne.mockResolvedValue(null);

      await expect(
        service.create(1, 7, { body: 'Hola' }, currentUser),
      ).rejects.toMatchObject(postNotFound);
    });

    it('should wrap any other database error', async () => {
      enrollmentRepositoryMock.findOne.mockResolvedValue({
        id: 1,
        role: ProjectRole.Member,
      });
      commentRepositoryMock.save.mockRejectedValue(new Error('db down'));

      await expect(
        service.create(1, 7, { body: 'Hola' }, currentUser),
      ).rejects.toBeInstanceOf(DbException);
    });
  });

  describe('delete', () => {
    it('should let the author delete their comment without checking roles', async () => {
      commentRepositoryMock.findOne.mockResolvedValue({ id: 3, author });

      await service.delete(1, 7, 3, currentUser);

      expect(commentRepositoryMock.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 3, post: { id: 7 } },
          withDeleted: true,
        }),
      );
      expect(enrollmentRepositoryMock.findOne).not.toHaveBeenCalled();
      expect(commentRepositoryMock.delete).toHaveBeenCalledWith({ id: 3 });
    });

    it.each([ProjectRole.Leader, ProjectRole.Admin])(
      "should let a member with the %s role delete another member's comment",
      async (role) => {
        commentRepositoryMock.findOne.mockResolvedValue({
          id: 3,
          author: { id: 5 },
        });
        enrollmentRepositoryMock.findOne.mockResolvedValue({ id: 2, role });

        await service.delete(1, 7, 3, currentUser);

        expect(commentRepositoryMock.delete).toHaveBeenCalledWith({ id: 3 });
      },
    );

    it.each([
      ['a member who is not the author', { id: 2, role: ProjectRole.Member }],
      ['a non-member', null],
    ])('should answer 403 to %s', async (_case, enrollment) => {
      commentRepositoryMock.findOne.mockResolvedValue({
        id: 3,
        author: { id: 5 },
      });
      enrollmentRepositoryMock.findOne.mockResolvedValue(enrollment);

      await expect(service.delete(1, 7, 3, currentUser)).rejects.toMatchObject({
        status: HttpStatus.FORBIDDEN,
        response: 'Acceso denegado',
      });
      expect(commentRepositoryMock.delete).not.toHaveBeenCalled();
    });

    it('should answer 404 when the comment is not on the post', async () => {
      commentRepositoryMock.findOne.mockResolvedValue(null);

      await expect(service.delete(1, 7, 3, currentUser)).rejects.toMatchObject(
        commentNotFound,
      );
      expect(commentRepositoryMock.delete).not.toHaveBeenCalled();
    });
  });
});
