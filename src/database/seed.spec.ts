import * as argon2 from 'argon2';
import { DataSource } from 'typeorm';
import { ProjectRole, RequestState } from '../enrollment/enrollment.entity';
import { ProjectType } from '../project/project.entity';
import { UserSystemRole } from '../user/user.entity';
import { Seed, seedOptions } from './seed';
import { SeedExtraProject, SeedUserKey } from './seed-projects';

describe('Seed extra projects', () => {
  // The repositories only build plain objects, which is all the factory needs
  const repo = { create: <T>(entity: T) => entity };
  const dataSource = { getRepository: () => repo } as unknown as DataSource;
  const seed = new Seed(dataSource);

  const userKeys: SeedUserKey[] = [
    'rizzoJuan',
    'villaCamila',
    'sanchezMarcos',
    'fanaroJose',
    'beniaSol',
  ];
  const users = Object.fromEntries(
    userKeys.map((key, i) => [key, { id: i + 1 }]),
  );
  const departments = { utnFrroIsi: { id: 1 } };
  const interests = { dataScience: { id: 1 } };
  const existing = [
    { id: 3, enrollments: [{ id: 7 }, { id: 9 }] },
  ] as unknown as Parameters<typeof seed['extraProjectsFactory']>[0];

  const toData = (data: Partial<SeedExtraProject>[]) =>
    data.map(
      (partial, i): SeedExtraProject => ({
        name: `Project ${i}`,
        type: ProjectType.Formal,
        creationDate: '2024-01-01',
        departments: ['utnFrroIsi'],
        interests: ['dataScience'],
        leader: 'rizzoJuan',
        size: 1,
        offset: 0,
        description: null,
        ...partial,
      }),
    );

  const build = (data: SeedExtraProject[]) =>
    seed['extraProjectsFactory'](
      existing,
      departments as never,
      users as never,
      interests as never,
      data,
    );

  it('should continue project and enrollment ids after the existing ones', () => {
    const projects = build(toData([{ size: 2 }, {}]));

    expect(projects.map((p) => p.id)).toEqual([4, 5]);
    expect(projects.flatMap((p) => p.enrollments.map((e) => e.id))).toEqual([
      10, 11, 12,
    ]);
  });

  it('should make the leader first and pick the other members after the offset, skipping the leader', () => {
    const projects = build(
      toData([{ leader: 'villaCamila', size: 3, offset: 0 }]),
    );

    const enrollments = projects[0].enrollments;
    expect(enrollments.map((e) => e.user.id)).toEqual([2, 1, 3]);
    expect(enrollments[0].role).toBe(ProjectRole.Leader);
    expect(
      enrollments.every((e) => e.requestState === RequestState.Accepted),
    ).toBe(true);
  });

  it('should wrap around the member pool', () => {
    const projects = build(
      toData([{ leader: 'rizzoJuan', size: 2, offset: 18 }]),
    );

    // 19 users in the pool, 18 others: offset 18 wraps to the first other member
    expect(projects[0].enrollments[1].user.id).toBe(2);
  });

  it('should make the first member an admin only in teams of four or more', () => {
    const projects = build(toData([{ size: 3 }, { size: 4 }]));

    expect(projects[0].enrollments[1].role).toBeUndefined();
    expect(projects[1].enrollments[1].role).toBe(ProjectRole.Admin);
    expect(projects[1].enrollments[2].role).toBeUndefined();
  });

  it('should build pending requests without a sender and invitations sent by the leader', () => {
    const projects = build(
      toData([{ requests: ['fanaroJose'], invitations: ['beniaSol'] }]),
    );

    const [, request, invitation] = projects[0].enrollments;
    expect(request.requestState).toBe(RequestState.Pending);
    expect(request.senderId).toBeUndefined();
    expect(invitation.requestState).toBe(RequestState.Pending);
    expect(invitation.senderId).toBe(users['rizzoJuan'].id);
  });

  it('should point each favorite at the id its project was saved with', () => {
    const data = toData([
      { favoritedBy: ['rizzoJuan', 'villaCamila'] },
      {},
      { favoritedBy: ['beniaSol'] },
    ]);
    const [a, b, c] = build(data);
    // Stored with other ids than the factory gave them, and saved out of order
    a.id = 40;
    b.id = 41;
    c.id = 42;

    const favorites = seed['extraFavoritesFactory'](
      [c, a, b],
      users as never,
      data,
    );

    expect(favorites.map((f) => [f.projectId, f.userId])).toEqual([
      [40, users['rizzoJuan'].id],
      [40, users['villaCamila'].id],
      [42, users['beniaSol'].id],
    ]);
  });

  it('should reject a project that was not saved', () => {
    const data = toData([{}, { favoritedBy: ['rizzoJuan'] }]);
    const [saved] = build(data);

    expect(() =>
      seed['extraFavoritesFactory']([saved], users as never, data),
    ).toThrow('Seed project "Project 1" wasn\'t saved');
  });

  it('should reject a project that repeats a user between members and requests', () => {
    expect(() =>
      build(
        toData([
          {
            leader: 'rizzoJuan',
            size: 2,
            offset: 0,
            requests: ['villaCamila'],
          },
        ]),
      ),
    ).toThrow('Seed project "Project 0" repeats a user');
  });

  it('should reject a request and an invitation for the same user', () => {
    expect(() =>
      build(
        toData([{ requests: ['fanaroJose'], invitations: ['fanaroJose'] }]),
      ),
    ).toThrow('repeats a user');
  });

  it('should reject a leader that is also requesting to join', () => {
    expect(() => build(toData([{ requests: ['rizzoJuan'] }]))).toThrow(
      'repeats a user',
    );
  });
});

describe('seedOptions', () => {
  it.each([
    ['dev', true],
    ['test', true],
    ['prod', false],
    [undefined, false],
  ])('should know the demo passwords for NODE_ENV=%s: %s', (env, known) => {
    expect(seedOptions(env).knownPasswords).toBe(known);
  });

  it('should seed the generated projects everywhere but in tests', () => {
    expect(seedOptions('test').extraProjects).toBe(false);
    expect(seedOptions('dev').extraProjects).toBe(true);
    expect(seedOptions('prod').extraProjects).toBe(true);
  });
});

describe('Seed users', () => {
  const hashTestTimeout = 30_000;
  const repo = { create: <T>(entity: T) => entity };
  const dataSource = { getRepository: () => repo } as unknown as DataSource;
  const seed = new Seed(dataSource);
  const departments = seed['researchDepartmentsFactory'](
    seed['facilitiesFactory'](seed['institutionsFactory']()),
  );
  const interests = seed['interestsFactory']();

  // Every user but the super admin, in the order Password_1, Password_2… go
  const demoUsers = async (knownPasswords: boolean) =>
    Object.values(
      await seed['usersFactory'](departments, interests, knownPasswords),
    ).filter((user) => user.systemRole !== UserSystemRole.SUPER_ADMIN);

  it(
    'should give demo users passwords nobody knows unless asked',
    async () => {
      const users = await demoUsers(false);

      expect(users).toHaveLength(20);
      for (const [i, user] of users.entries()) {
        expect(await argon2.verify(user.password, `Password_${i + 1}`)).toBe(
          false,
        );
      }
    },
    hashTestTimeout,
  );

  it(
    'should give demo users Password_<n> when asked',
    async () => {
      const users = await demoUsers(true);

      expect(users).toHaveLength(20);
      for (const [i, user] of users.entries()) {
        expect(await argon2.verify(user.password, `Password_${i + 1}`)).toBe(
          true,
        );
      }
    },
    hashTestTimeout,
  );
});
