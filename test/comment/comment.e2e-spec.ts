import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import * as cookieParser from 'cookie-parser';
import { DataSource, In } from 'typeorm';
import { createCommentTestingApp } from './comment.e2e.module';
import { Comment } from '../../src/comment/comment.entity';
import { Post } from '../../src/post/post.entity';
import { Project } from '../../src/project/project.entity';
import { User } from '../../src/user/user.entity';
import {
  Enrollment,
  ProjectRole,
  RequestState,
} from '../../src/enrollment/enrollment.entity';
import { resetThrottling } from '../utils/throttler.e2e';

// Seed data: project 1 is led by user 2 and has user 1 as a member. Users 8
// and 9 have no enrollment in project 1. User 16 hasn't verified its email.
const projectId = 1;
const otherProjectId = 2;
const missingProjectId = 9999;
const leaderId = 2;
const leader = { email: 'user2@example.com', password: 'Password_2' };
const memberId = 1;
const member = { email: 'user1@example.com', password: 'Password_1' };
const outsiderId = 8;
const outsider = { email: 'user8@example.com', password: 'Password_8' };
const adminId = 9;
const admin = { email: 'user9@example.com', password: 'Password_9' };

const projectNotFoundMessage = 'El ID no coincide con ningún proyecto';
const postNotFoundMessage = 'Publicación no encontrada';
const commentNotFoundMessage = 'Comentario no encontrado';

describe('Post comments (e2e)', () => {
  let app: INestApplication;
  let conn: DataSource;
  let seededPostIds: number[];
  let seededCommentIds: number[];

  const login = async (credentials: { email: string; password: string }) => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send(credentials);
    return res.header['set-cookie'][0] as string;
  };

  const commentsUrl = (postId: number, id = projectId) =>
    `/projects/${id}/posts/${postId}/comments`;

  const createComment = (
    cookie: string,
    postId: number,
    body: unknown,
    id = projectId,
  ) =>
    request(app.getHttpServer())
      .post(commentsUrl(postId, id))
      .set('Cookie', cookie)
      .send({ body });

  const listComments = (postId: number, id = projectId) =>
    request(app.getHttpServer()).get(commentsUrl(postId, id));

  const deleteComment = (
    cookie: string,
    postId: number,
    commentId: number,
    id = projectId,
  ) =>
    request(app.getHttpServer())
      .delete(`${commentsUrl(postId, id)}/${commentId}`)
      .set('Cookie', cookie);

  const countComments = (postId: number) =>
    conn.getRepository(Comment).count({ where: { post: { id: postId } } });

  const findComment = (commentId: number) =>
    conn.getRepository(Comment).findOneBy({ id: commentId });

  const insertPost = (authorId: number, body: string, id = projectId) =>
    conn.getRepository(Post).save({
      body,
      project: { id },
      author: { id: authorId },
    });

  const insertComment = (
    postId: number,
    authorId: number,
    body: string,
    creationDate?: Date,
  ) =>
    conn.getRepository(Comment).save({
      body,
      post: { id: postId },
      author: { id: authorId },
      creationDate,
    });

  const listedCommentCount = async (postId: number) => {
    const res = await request(app.getHttpServer()).get(
      `/projects/${projectId}/posts?limit=50`,
    );
    expect(res.status).toBe(200);
    return res.body.posts.find((post: Post) => post.id === postId).commentCount;
  };

  const enroll = (
    userId: number,
    requestState: RequestState,
    role?: ProjectRole,
  ) =>
    conn.getRepository(Enrollment).save({
      project: { id: projectId },
      user: { id: userId },
      requestState,
      role,
    });

  beforeAll(async () => {
    const testingAppCreationResult = await createCommentTestingApp();
    app = testingAppCreationResult.app;
    app.use(cookieParser());
    await app.init();

    conn = app.get(DataSource);
    await conn.runMigrations();
  });

  beforeEach(async () => {
    seededPostIds = (
      await conn.getRepository(Post).find({ select: { id: true } })
    ).map((post) => post.id);
    seededCommentIds = (
      await conn.getRepository(Comment).find({ select: { id: true } })
    ).map((comment) => comment.id);
  });

  afterEach(async () => {
    await resetThrottling(app);
    await conn.getRepository(Project).restore(projectId);
    await conn.getRepository(User).restore(outsiderId);
    // Keep only the seeded comments and posts
    await conn
      .createQueryBuilder()
      .delete()
      .from(Comment)
      .where(seededCommentIds.length ? 'id NOT IN (:...ids)' : 'true', {
        ids: seededCommentIds,
      })
      .execute();
    await conn
      .createQueryBuilder()
      .delete()
      .from(Post)
      .where(seededPostIds.length ? 'id NOT IN (:...ids)' : 'true', {
        ids: seededPostIds,
      })
      .execute();
    await conn.getRepository(Enrollment).delete({
      project: { id: projectId },
      user: { id: In([outsiderId, adminId]) },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  describe('POST /projects/:id/posts/:postId/comments', () => {
    it('AC1: a member comments on a post and gets the comment back', async () => {
      const post = await insertPost(leaderId, 'Novedades');
      const cookie = await login(member);
      const body = '  Buen avance.\nSegunda línea.\n\nTercera.  ';

      const res = await createComment(cookie, post.id, body);

      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        id: expect.any(Number),
        body: 'Buen avance.\nSegunda línea.\n\nTercera.',
        creationDate: expect.any(String),
        author: { id: memberId, firstName: 'Juan', lastName: 'Rizzo' },
      });
      const stored = await conn.getRepository(Comment).findOne({
        where: { id: res.body.id },
        relations: { author: true, post: true },
      });
      expect(stored.body).toBe('Buen avance.\nSegunda línea.\n\nTercera.');
      expect(stored.author.id).toBe(memberId);
      expect(stored.post.id).toBe(post.id);
    });

    it('AC1: the leader comments on their own post', async () => {
      const post = await insertPost(leaderId, 'Novedades');
      const cookie = await login(leader);

      const res = await createComment(cookie, post.id, 'Sumo un dato');

      expect(res.status).toBe(201);
      expect(res.body.author).toEqual({
        id: leaderId,
        firstName: 'Camila',
        lastName: 'Villa',
      });
    });

    it('AC1: a body of exactly 2,000 characters is accepted', async () => {
      const post = await insertPost(leaderId, 'Novedades');
      const cookie = await login(member);

      const res = await createComment(cookie, post.id, 'a'.repeat(2000));

      expect(res.status).toBe(201);
    });

    describe('AC2: a user who is not a member gets 403 and no comment is created', () => {
      it('with no enrollment', async () => {
        const post = await insertPost(leaderId, 'Novedades');
        const cookie = await login(outsider);

        const res = await createComment(cookie, post.id, 'Hola');

        expect(res.status).toBe(403);
        expect(res.body.message).toBe('Acceso denegado');
        expect(await countComments(post.id)).toBe(0);
      });

      it.each([
        RequestState.Pending,
        RequestState.Rejected,
        RequestState.Declined,
        RequestState.Unenrolled,
        RequestState.Kicked,
      ])('with a %s enrollment', async (requestState) => {
        await enroll(outsiderId, requestState, ProjectRole.Admin);
        const post = await insertPost(leaderId, 'Novedades');
        const cookie = await login(outsider);

        const res = await createComment(cookie, post.id, 'Hola');

        expect(res.status).toBe(403);
        expect(await countComments(post.id)).toBe(0);
      });
    });

    it('AC2: no session gets 401 and no comment is created', async () => {
      const post = await insertPost(leaderId, 'Novedades');

      const res = await request(app.getHttpServer())
        .post(commentsUrl(post.id))
        .send({ body: 'Hola' });

      expect(res.status).toBe(401);
      expect(res.body.message).toBe('No autorizado');
      expect(await countComments(post.id)).toBe(0);
    });

    it('AC2: a user with an unverified email gets 401', async () => {
      const post = await insertPost(leaderId, 'Novedades');
      const cookie = await login({
        email: 'user16@example.com',
        password: 'Password_16',
      });

      const res = await createComment(cookie, post.id, 'Hola');

      expect(res.status).toBe(401);
      expect(await countComments(post.id)).toBe(0);
    });

    describe('AC3: an invalid body gets 400 and no comment is created', () => {
      it.each([
        ['empty', '', 'body should not be empty'],
        ['only spaces', '   \n  ', 'body should not be empty'],
        [
          'over 2,000 characters',
          'a'.repeat(2001),
          'body must be shorter than or equal to 2000 characters',
        ],
        ['missing', undefined, 'body should not be empty'],
        ['not a string', 42, 'body must be a string'],
      ])('%s', async (_case, body, message) => {
        const post = await insertPost(leaderId, 'Novedades');
        const cookie = await login(member);

        const res = await createComment(cookie, post.id, body);

        expect(res.status).toBe(400);
        expect(res.body.message).toContain(message);
        expect(await countComments(post.id)).toBe(0);
      });
    });

    it('AC7: a post that does not exist gets 404', async () => {
      const cookie = await login(member);

      const res = await createComment(cookie, 999999, 'Hola');

      expect(res.status).toBe(404);
      expect(res.body.message).toBe(postNotFoundMessage);
    });

    it('AC7: a post of another project gets 404 and no comment is created', async () => {
      const post = await insertPost(memberId, 'Ajeno', otherProjectId);
      const cookie = await login(member);

      const res = await createComment(cookie, post.id, 'Hola');

      expect(res.status).toBe(404);
      expect(res.body.message).toBe(postNotFoundMessage);
      expect(await countComments(post.id)).toBe(0);
    });

    it('a project that does not exist gets 404', async () => {
      const cookie = await login(member);

      const res = await createComment(
        cookie,
        seededPostIds[0],
        'Hola',
        missingProjectId,
      );

      expect(res.status).toBe(404);
      expect(res.body.message).toBe(projectNotFoundMessage);
    });

    it('a soft-deleted project gets 404 and no comment is created', async () => {
      const post = await insertPost(leaderId, 'Novedades');
      await conn.getRepository(Project).softDelete(projectId);
      const cookie = await login(member);

      const res = await createComment(cookie, post.id, 'Hola');

      expect(res.status).toBe(404);
      expect(res.body.message).toBe(projectNotFoundMessage);
      expect(await countComments(post.id)).toBe(0);
    });
  });

  describe('GET /projects/:id/posts/:postId/comments', () => {
    const insertThreeComments = async (postId: number) => {
      // Inserted newest first, so the order comes from the dates
      const third = await insertComment(
        postId,
        memberId,
        'Tercero',
        new Date('2024-05-03T10:00:00Z'),
      );
      const first = await insertComment(
        postId,
        leaderId,
        'Primero',
        new Date('2024-05-01T10:00:00Z'),
      );
      const second = await insertComment(
        postId,
        memberId,
        'Segundo',
        new Date('2024-05-02T10:00:00Z'),
      );
      return [first, second, third];
    };

    it('AC4: anyone gets all the comments, oldest first', async () => {
      const post = await insertPost(leaderId, 'Novedades');
      const [first, second, third] = await insertThreeComments(post.id);

      const res = await listComments(post.id);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        comments: [
          {
            id: first.id,
            body: 'Primero',
            creationDate: '2024-05-01T10:00:00.000Z',
            author: { id: leaderId, firstName: 'Camila', lastName: 'Villa' },
          },
          {
            id: second.id,
            body: 'Segundo',
            creationDate: '2024-05-02T10:00:00.000Z',
            author: { id: memberId, firstName: 'Juan', lastName: 'Rizzo' },
          },
          {
            id: third.id,
            body: 'Tercero',
            creationDate: '2024-05-03T10:00:00.000Z',
            author: { id: memberId, firstName: 'Juan', lastName: 'Rizzo' },
          },
        ],
      });
    });

    it('AC4: a logged-in user gets the same list', async () => {
      const post = await insertPost(leaderId, 'Novedades');
      await insertThreeComments(post.id);
      const cookie = await login(outsider);

      const res = await listComments(post.id).set('Cookie', cookie);

      expect(res.status).toBe(200);
      expect(res.body.comments.map((c: Comment) => c.body)).toEqual([
        'Primero',
        'Segundo',
        'Tercero',
      ]);
    });

    it('AC4: a post with no comments gets an empty list', async () => {
      const post = await insertPost(leaderId, 'Novedades');

      const res = await listComments(post.id);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ comments: [] });
    });

    it('AC5: the post list carries the comment count', async () => {
      const post = await insertPost(leaderId, 'Novedades');
      const quiet = await insertPost(leaderId, 'Sin comentarios');
      await insertThreeComments(post.id);

      expect(await listedCommentCount(post.id)).toBe(3);
      expect(await listedCommentCount(quiet.id)).toBe(0);
    });

    it('AC7: a post that does not exist gets 404', async () => {
      const res = await listComments(999999);

      expect(res.status).toBe(404);
      expect(res.body.message).toBe(postNotFoundMessage);
    });

    it('AC7: a post of another project gets 404', async () => {
      const post = await insertPost(memberId, 'Ajeno', otherProjectId);
      await insertComment(post.id, memberId, 'Hola');

      const res = await listComments(post.id);

      expect(res.status).toBe(404);
      expect(res.body.message).toBe(postNotFoundMessage);
    });

    it('a soft-deleted project gets 404', async () => {
      const post = await insertPost(leaderId, 'Novedades');
      await conn.getRepository(Project).softDelete(projectId);

      const res = await listComments(post.id);

      expect(res.status).toBe(404);
      expect(res.body.message).toBe(projectNotFoundMessage);
    });

    it("a soft-deleted user's comment is still listed with their name", async () => {
      const post = await insertPost(leaderId, 'Novedades');
      await insertComment(post.id, outsiderId, 'Antes de irme');
      await conn.getRepository(User).softDelete(outsiderId);

      const res = await listComments(post.id);

      expect(res.status).toBe(200);
      expect(res.body.comments).toEqual([
        expect.objectContaining({
          body: 'Antes de irme',
          author: {
            id: outsiderId,
            firstName: expect.any(String),
            lastName: expect.any(String),
          },
        }),
      ]);
    });
  });

  describe('DELETE /projects/:id/posts/:postId/comments/:commentId', () => {
    it('AC6: the author deletes their comment and the count goes down', async () => {
      const post = await insertPost(leaderId, 'Novedades');
      await insertComment(post.id, leaderId, 'Queda');
      const comment = await insertComment(post.id, memberId, 'Para borrar');
      expect(await listedCommentCount(post.id)).toBe(2);
      const cookie = await login(member);

      const res = await deleteComment(cookie, post.id, comment.id);

      expect(res.status).toBe(200);
      expect(await findComment(comment.id)).toBeNull();
      expect(await listedCommentCount(post.id)).toBe(1);
    });

    it("AC6: the leader deletes another member's comment", async () => {
      const post = await insertPost(memberId, 'Novedades');
      const comment = await insertComment(post.id, memberId, 'Para moderar');
      const cookie = await login(leader);

      const res = await deleteComment(cookie, post.id, comment.id);

      expect(res.status).toBe(200);
      expect(await findComment(comment.id)).toBeNull();
    });

    it("AC6: a project admin deletes another member's comment", async () => {
      await enroll(adminId, RequestState.Accepted, ProjectRole.Admin);
      const post = await insertPost(memberId, 'Novedades');
      const comment = await insertComment(post.id, memberId, 'Para moderar');
      const cookie = await login(admin);

      const res = await deleteComment(cookie, post.id, comment.id);

      expect(res.status).toBe(200);
      expect(await findComment(comment.id)).toBeNull();
    });

    it('AC6: a member who is not the author gets 403 and the comment stays', async () => {
      const post = await insertPost(leaderId, 'Novedades');
      const comment = await insertComment(post.id, leaderId, 'Del líder');
      const cookie = await login(member);

      const res = await deleteComment(cookie, post.id, comment.id);

      expect(res.status).toBe(403);
      expect(res.body.message).toBe('Acceso denegado');
      expect(await findComment(comment.id)).not.toBeNull();
    });

    it("AC6: the post's author gets 403 on another member's comment", async () => {
      const post = await insertPost(memberId, 'Novedades');
      const comment = await insertComment(post.id, leaderId, 'Del líder');
      const cookie = await login(member);

      const res = await deleteComment(cookie, post.id, comment.id);

      expect(res.status).toBe(403);
      expect(await findComment(comment.id)).not.toBeNull();
    });

    it('AC6: a non-member gets 403 and the comment stays', async () => {
      const post = await insertPost(leaderId, 'Novedades');
      const comment = await insertComment(post.id, memberId, 'Del miembro');
      const cookie = await login(outsider);

      const res = await deleteComment(cookie, post.id, comment.id);

      expect(res.status).toBe(403);
      expect(await findComment(comment.id)).not.toBeNull();
    });

    it('AC6: a kicked admin gets 403 and the comment stays', async () => {
      await enroll(adminId, RequestState.Kicked, ProjectRole.Admin);
      const post = await insertPost(leaderId, 'Novedades');
      const comment = await insertComment(post.id, memberId, 'Del miembro');
      const cookie = await login(admin);

      const res = await deleteComment(cookie, post.id, comment.id);

      expect(res.status).toBe(403);
      expect(await findComment(comment.id)).not.toBeNull();
    });

    it('AC6: no session gets 401 and the comment stays', async () => {
      const post = await insertPost(leaderId, 'Novedades');
      const comment = await insertComment(post.id, memberId, 'Del miembro');

      const res = await request(app.getHttpServer()).delete(
        `${commentsUrl(post.id)}/${comment.id}`,
      );

      expect(res.status).toBe(401);
      expect(await findComment(comment.id)).not.toBeNull();
    });

    it('AC6: an author who is no longer a member still deletes their comment', async () => {
      const enrollment = await enroll(outsiderId, RequestState.Accepted);
      const post = await insertPost(leaderId, 'Novedades');
      const cookie = await login(outsider);
      const created = await createComment(cookie, post.id, 'Antes de irme');
      expect(created.status).toBe(201);
      await conn
        .getRepository(Enrollment)
        .update(enrollment.id, { requestState: RequestState.Kicked });

      const res = await deleteComment(cookie, post.id, created.body.id);

      expect(res.status).toBe(200);
      expect(await findComment(created.body.id)).toBeNull();
    });

    it('AC7: a comment that does not exist gets 404', async () => {
      const post = await insertPost(leaderId, 'Novedades');
      const cookie = await login(leader);

      const res = await deleteComment(cookie, post.id, 999999);

      expect(res.status).toBe(404);
      expect(res.body.message).toBe(commentNotFoundMessage);
    });

    it('AC7: a comment of another post gets 404 and stays', async () => {
      const post = await insertPost(leaderId, 'Novedades');
      const otherPost = await insertPost(leaderId, 'Otra');
      const comment = await insertComment(otherPost.id, memberId, 'Hola');
      const cookie = await login(leader);

      const res = await deleteComment(cookie, post.id, comment.id);

      expect(res.status).toBe(404);
      expect(res.body.message).toBe(commentNotFoundMessage);
      expect(await findComment(comment.id)).not.toBeNull();
    });

    it('AC7: a post of another project gets 404 and the comment stays', async () => {
      const post = await insertPost(memberId, 'Ajeno', otherProjectId);
      const comment = await insertComment(post.id, memberId, 'Hola');
      const cookie = await login(leader);

      const res = await deleteComment(cookie, post.id, comment.id);

      expect(res.status).toBe(404);
      expect(res.body.message).toBe(postNotFoundMessage);
      expect(await findComment(comment.id)).not.toBeNull();
    });
  });

  it('AC8: deleting a post deletes its comments', async () => {
    const post = await insertPost(memberId, 'Con comentarios');
    const first = await insertComment(post.id, leaderId, 'Uno');
    const second = await insertComment(post.id, memberId, 'Dos');
    const cookie = await login(leader);

    const res = await request(app.getHttpServer())
      .delete(`/projects/${projectId}/posts/${post.id}`)
      .set('Cookie', cookie);

    expect(res.status).toBe(200);
    expect(await findComment(first.id)).toBeNull();
    expect(await findComment(second.id)).toBeNull();
  });

  describe('Seed', () => {
    it("AC9: two of project 1's posts have comments by other members, and one has none", async () => {
      const posts = await conn.getRepository(Post).find({
        where: { id: In(seededPostIds), project: { id: projectId } },
        relations: { author: true },
      });
      const comments = await conn.getRepository(Comment).find({
        where: { id: In(seededCommentIds) },
        relations: { author: true, post: true },
      });
      const memberIds = [leaderId, memberId];

      const commentedByOthers = posts.filter((post) =>
        comments.some(
          (comment) =>
            comment.post.id === post.id &&
            comment.author.id !== post.author.id &&
            memberIds.includes(comment.author.id),
        ),
      );
      const withoutComments = posts.filter(
        (post) => !comments.some((comment) => comment.post.id === post.id),
      );

      expect(commentedByOthers.length).toBeGreaterThanOrEqual(2);
      expect(withoutComments.length).toBeGreaterThanOrEqual(1);
    });
  });
});
