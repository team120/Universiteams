import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import * as cookieParser from 'cookie-parser';
import { DataSource, In } from 'typeorm';
import { createPostTestingApp } from './post.e2e.module';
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

describe('Project posts (e2e)', () => {
  let app: INestApplication;
  let conn: DataSource;
  let seededPostIds: number[];

  const login = async (credentials: { email: string; password: string }) => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send(credentials);
    return res.header['set-cookie'][0] as string;
  };

  const createPost = (cookie: string, body: unknown, id = projectId) =>
    request(app.getHttpServer())
      .post(`/projects/${id}/posts`)
      .set('Cookie', cookie)
      .send({ body });

  const listPosts = (query = '', id = projectId) =>
    request(app.getHttpServer()).get(`/projects/${id}/posts${query}`);

  const deletePost = (cookie: string, postId: number, id = projectId) =>
    request(app.getHttpServer())
      .delete(`/projects/${id}/posts/${postId}`)
      .set('Cookie', cookie);

  const countPosts = (id = projectId) =>
    conn.getRepository(Post).count({ where: { project: { id } } });

  const insertPost = (authorId: number, body: string, id = projectId) =>
    conn.getRepository(Post).save({
      body,
      project: { id },
      author: { id: authorId },
    });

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
    const testingAppCreationResult = await createPostTestingApp();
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
  });

  afterEach(async () => {
    await resetThrottling(app);
    await conn.getRepository(Project).restore(projectId);
    await conn.getRepository(User).restore(outsiderId);
    // Keep only the seeded posts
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

  describe('POST /projects/:id/posts', () => {
    it('AC1: a member creates a post and gets it back', async () => {
      const cookie = await login(member);
      const body = '  Primer avance.\nSegunda línea.\n\nTercera.  ';

      const res = await createPost(cookie, body);

      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        id: expect.any(Number),
        body: 'Primer avance.\nSegunda línea.\n\nTercera.',
        creationDate: expect.any(String),
        author: {
          id: memberId,
          firstName: 'Juan',
          lastName: 'Rizzo',
          projectRole: ProjectRole.Member,
        },
        commentCount: 0,
      });
      const stored = await conn
        .getRepository(Post)
        .findOne({ where: { id: res.body.id }, relations: { author: true } });
      expect(stored.body).toBe('Primer avance.\nSegunda línea.\n\nTercera.');
      expect(stored.author.id).toBe(memberId);
    });

    it("AC1: the leader's post carries the Leader role", async () => {
      const cookie = await login(leader);

      const res = await createPost(cookie, 'Novedades del equipo');

      expect(res.status).toBe(201);
      expect(res.body.author).toEqual(
        expect.objectContaining({
          id: leaderId,
          projectRole: ProjectRole.Leader,
        }),
      );
    });

    it('AC1: a body of exactly 5,000 characters is accepted', async () => {
      const cookie = await login(member);

      const res = await createPost(cookie, 'a'.repeat(5000));

      expect(res.status).toBe(201);
    });

    describe('AC2: a user who is not a member gets 403 and no post is created', () => {
      it('with no enrollment', async () => {
        const cookie = await login(outsider);
        const before = await countPosts();

        const res = await createPost(cookie, 'Hola');

        expect(res.status).toBe(403);
        expect(res.body.message).toBe('Acceso denegado');
        expect(await countPosts()).toBe(before);
      });

      it.each([
        RequestState.Pending,
        RequestState.Rejected,
        RequestState.Declined,
        RequestState.Unenrolled,
        RequestState.Kicked,
      ])('with a %s enrollment', async (requestState) => {
        await enroll(outsiderId, requestState, ProjectRole.Admin);
        const cookie = await login(outsider);
        const before = await countPosts();

        const res = await createPost(cookie, 'Hola');

        expect(res.status).toBe(403);
        expect(await countPosts()).toBe(before);
      });
    });

    it('AC3: no session gets 401', async () => {
      const before = await countPosts();

      const res = await request(app.getHttpServer())
        .post(`/projects/${projectId}/posts`)
        .send({ body: 'Hola' });

      expect(res.status).toBe(401);
      expect(res.body.message).toBe('No autorizado');
      expect(await countPosts()).toBe(before);
    });

    it('AC3: a user with an unverified email gets 401', async () => {
      const cookie = await login({
        email: 'user16@example.com',
        password: 'Password_16',
      });

      const res = await createPost(cookie, 'Hola');

      expect(res.status).toBe(401);
    });

    describe('AC4: an invalid body gets 400 and no post is created', () => {
      it.each([
        ['empty', '', 'body should not be empty'],
        ['only spaces', '   \n  ', 'body should not be empty'],
        [
          'over 5,000 characters',
          'a'.repeat(5001),
          'body must be shorter than or equal to 5000 characters',
        ],
        ['missing', undefined, 'body should not be empty'],
      ])('%s', async (_case, body, message) => {
        const cookie = await login(member);
        const before = await countPosts();

        const res = await createPost(cookie, body);

        expect(res.status).toBe(400);
        expect(res.body.message).toContain(message);
        expect(await countPosts()).toBe(before);
      });
    });

    it('AC6: a project that does not exist gets 404', async () => {
      const cookie = await login(member);

      const res = await createPost(cookie, 'Hola', missingProjectId);

      expect(res.status).toBe(404);
      expect(res.body.message).toBe(projectNotFoundMessage);
    });

    it('AC6: a soft-deleted project gets 404 and no post is created', async () => {
      await conn.getRepository(Project).softDelete(projectId);
      const cookie = await login(member);
      const before = await countPosts();

      const res = await createPost(cookie, 'Hola');

      expect(res.status).toBe(404);
      expect(res.body.message).toBe(projectNotFoundMessage);
      expect(await countPosts()).toBe(before);
    });
  });

  describe('GET /projects/:id/posts', () => {
    const fillProjectToTwelvePosts = async () => {
      const missing = 12 - (await countPosts());
      for (let i = 0; i < missing; i++) {
        await insertPost(memberId, `Avance ${i}`);
      }
    };

    it('AC5: anyone gets the 10 newest posts and the total count', async () => {
      await fillProjectToTwelvePosts();

      const res = await listPosts();

      expect(res.status).toBe(200);
      expect(res.body.postCount).toBe(12);
      expect(res.body.posts).toHaveLength(10);
      const dates = res.body.posts.map((post: Post) =>
        new Date(post.creationDate).getTime(),
      );
      expect(dates).toEqual([...dates].sort((a, b) => b - a));
      expect(res.body.posts[0]).toEqual({
        id: expect.any(Number),
        body: expect.any(String),
        creationDate: expect.any(String),
        author: {
          id: memberId,
          firstName: 'Juan',
          lastName: 'Rizzo',
          projectRole: ProjectRole.Member,
        },
        commentCount: 0,
      });
    });

    it('AC5: a logged-in user gets the same list', async () => {
      await fillProjectToTwelvePosts();
      const cookie = await login(outsider);

      const res = await listPosts().set('Cookie', cookie);

      expect(res.status).toBe(200);
      expect(res.body.postCount).toBe(12);
      expect(res.body.posts).toHaveLength(10);
    });

    it('AC5: offset 10 returns the remaining 2, with no repeats', async () => {
      await fillProjectToTwelvePosts();

      const first = await listPosts('?offset=0&limit=10');
      const rest = await listPosts('?offset=10&limit=10');

      expect(rest.status).toBe(200);
      expect(rest.body.postCount).toBe(12);
      expect(rest.body.posts).toHaveLength(2);
      const ids = [...first.body.posts, ...rest.body.posts].map(
        (post: Post) => post.id,
      );
      expect(new Set(ids).size).toBe(12);
    });

    it('AC5: limit is at most 50', async () => {
      expect((await listPosts('?limit=50')).status).toBe(200);
      const res = await listPosts('?limit=51');

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('limit must not be greater than 50');
    });

    it("AC5: only the project's own posts are listed", async () => {
      await insertPost(memberId, 'Post de otro proyecto', otherProjectId);
      const before = await countPosts();

      const res = await listPosts();

      expect(res.body.postCount).toBe(before);
      expect(res.body.posts.map((post: Post) => post.body)).not.toContain(
        'Post de otro proyecto',
      );
    });

    it('AC6: a project that does not exist gets 404', async () => {
      const res = await listPosts('', missingProjectId);

      expect(res.status).toBe(404);
      expect(res.body.message).toBe(projectNotFoundMessage);
    });

    it('AC6: a soft-deleted project gets 404', async () => {
      await conn.getRepository(Project).softDelete(projectId);

      const res = await listPosts();

      expect(res.status).toBe(404);
      expect(res.body.message).toBe(projectNotFoundMessage);
    });
  });

  describe('DELETE /projects/:id/posts/:postId', () => {
    it('AC7: the author deletes their post', async () => {
      const post = await insertPost(memberId, 'Para borrar');
      const before = (await listPosts()).body.postCount;
      const cookie = await login(member);

      const res = await deletePost(cookie, post.id);

      expect(res.status).toBe(200);
      const after = await listPosts();
      expect(after.body.postCount).toBe(before - 1);
      expect(after.body.posts.map((p: Post) => p.id)).not.toContain(post.id);
    });

    it("AC8: the leader deletes another member's post", async () => {
      const post = await insertPost(memberId, 'Para moderar');
      const cookie = await login(leader);

      const res = await deletePost(cookie, post.id);

      expect(res.status).toBe(200);
      expect(
        await conn.getRepository(Post).findOneBy({ id: post.id }),
      ).toBeNull();
    });

    it("AC8: an admin deletes another member's post", async () => {
      await enroll(adminId, RequestState.Accepted, ProjectRole.Admin);
      const post = await insertPost(memberId, 'Para moderar');
      const cookie = await login(admin);

      const res = await deletePost(cookie, post.id);

      expect(res.status).toBe(200);
      expect(
        await conn.getRepository(Post).findOneBy({ id: post.id }),
      ).toBeNull();
    });

    it("AC8: a member who isn't the author gets 403 and the post stays", async () => {
      const post = await insertPost(leaderId, 'Del lider');
      const cookie = await login(member);

      const res = await deletePost(cookie, post.id);

      expect(res.status).toBe(403);
      expect(res.body.message).toBe('Acceso denegado');
      expect(
        await conn.getRepository(Post).findOneBy({ id: post.id }),
      ).not.toBeNull();
    });

    it('AC8: a non-member gets 403 and the post stays', async () => {
      const post = await insertPost(memberId, 'Del miembro');
      const cookie = await login(outsider);

      const res = await deletePost(cookie, post.id);

      expect(res.status).toBe(403);
      expect(
        await conn.getRepository(Post).findOneBy({ id: post.id }),
      ).not.toBeNull();
    });

    it('AC8: a kicked admin gets 403 and the post stays', async () => {
      await enroll(adminId, RequestState.Kicked, ProjectRole.Admin);
      const post = await insertPost(memberId, 'Del miembro');
      const cookie = await login(admin);

      const res = await deletePost(cookie, post.id);

      expect(res.status).toBe(403);
      expect(
        await conn.getRepository(Post).findOneBy({ id: post.id }),
      ).not.toBeNull();
    });

    it('AC8: no session gets 401 and the post stays', async () => {
      const post = await insertPost(memberId, 'Del miembro');

      const res = await request(app.getHttpServer()).delete(
        `/projects/${projectId}/posts/${post.id}`,
      );

      expect(res.status).toBe(401);
      expect(
        await conn.getRepository(Post).findOneBy({ id: post.id }),
      ).not.toBeNull();
    });

    it('AC9: a post that does not exist gets 404', async () => {
      const cookie = await login(leader);

      const res = await deletePost(cookie, 999999);

      expect(res.status).toBe(404);
      expect(res.body.message).toBe(postNotFoundMessage);
    });

    it('AC9: a post of another project gets 404 and stays', async () => {
      const post = await insertPost(
        memberId,
        'En otro proyecto',
        otherProjectId,
      );
      const cookie = await login(leader);

      const res = await deletePost(cookie, post.id);

      expect(res.status).toBe(404);
      expect(res.body.message).toBe(postNotFoundMessage);
      expect(
        await conn.getRepository(Post).findOneBy({ id: post.id }),
      ).not.toBeNull();
    });
  });

  describe('Authors who are no longer members', () => {
    const findListedPost = async (postId: number) => {
      const res = await listPosts('?limit=50');
      expect(res.status).toBe(200);
      return res.body.posts.find((post: Post) => post.id === postId);
    };

    it.each([RequestState.Kicked, RequestState.Unenrolled])(
      'a %s author is listed with no project role and can still delete their post',
      async (requestState) => {
        const enrollment = await enroll(outsiderId, RequestState.Accepted);
        const cookie = await login(outsider);
        const created = await createPost(cookie, 'Antes de irme');
        expect(created.status).toBe(201);
        await conn
          .getRepository(Enrollment)
          .update(enrollment.id, { requestState });

        const listed = await findListedPost(created.body.id);
        expect(listed.author).toEqual({
          id: outsiderId,
          firstName: expect.any(String),
          lastName: expect.any(String),
          projectRole: null,
        });

        const res = await deletePost(cookie, created.body.id);

        expect(res.status).toBe(200);
        expect(
          await conn.getRepository(Post).findOneBy({ id: created.body.id }),
        ).toBeNull();
      },
    );

    it('a soft-deleted author is still listed, and the leader can delete the post', async () => {
      const post = await insertPost(outsiderId, 'De un usuario dado de baja');
      await conn.getRepository(User).softDelete(outsiderId);

      const listed = await findListedPost(post.id);
      expect(listed.author).toEqual({
        id: outsiderId,
        firstName: expect.any(String),
        lastName: expect.any(String),
        projectRole: null,
      });

      const res = await deletePost(await login(leader), post.id);

      expect(res.status).toBe(200);
      expect(
        await conn.getRepository(Post).findOneBy({ id: post.id }),
      ).toBeNull();
    });
  });

  describe('Seed', () => {
    it('AC10: project 1 has at least 3 posts by its members, with different dates', async () => {
      const posts = await conn.getRepository(Post).find({
        where: { id: In(seededPostIds), project: { id: projectId } },
        relations: { author: true },
      });

      expect(posts.length).toBeGreaterThanOrEqual(3);
      const authorIds = posts.map((post) => post.author.id);
      expect(authorIds).toEqual(expect.arrayContaining([leaderId, memberId]));
      const dates = new Set(posts.map((post) => post.creationDate.getTime()));
      expect(dates.size).toBe(posts.length);
    });
  });
});
