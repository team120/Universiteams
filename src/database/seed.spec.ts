import { DataSource } from 'typeorm';
import { ProjectRole, RequestState } from '../enrollment/enrollment.entity';
import { ProjectType } from '../project/project.entity';
import { Seed } from './seed';
import { SeedExtraProject, SeedUserKey } from './seed-projects';

describe('Seed extraProjectsFactory', () => {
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

  const build = (data: Partial<SeedExtraProject>[]) => {
    const full = data.map(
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
    return seed['extraProjectsFactory'](
      existing,
      departments as never,
      users as never,
      interests as never,
      full,
    );
  };

  it('should continue project and enrollment ids after the existing ones', () => {
    const { projects } = build([{ size: 2 }, {}]);

    expect(projects.map((p) => p.id)).toEqual([4, 5]);
    expect(projects.flatMap((p) => p.enrollments.map((e) => e.id))).toEqual([
      10, 11, 12,
    ]);
  });

  it('should make the leader first and pick the other members after the offset, skipping the leader', () => {
    const { projects } = build([{ leader: 'villaCamila', size: 3, offset: 0 }]);

    const enrollments = projects[0].enrollments;
    expect(enrollments.map((e) => e.user.id)).toEqual([2, 1, 3]);
    expect(enrollments[0].role).toBe(ProjectRole.Leader);
    expect(
      enrollments.every((e) => e.requestState === RequestState.Accepted),
    ).toBe(true);
  });

  it('should wrap around the member pool', () => {
    const { projects } = build([{ leader: 'rizzoJuan', size: 2, offset: 18 }]);

    // 19 users in the pool, 18 others: offset 18 wraps to the first other member
    expect(projects[0].enrollments[1].user.id).toBe(2);
  });

  it('should make the first member an admin only in teams of four or more', () => {
    const { projects } = build([{ size: 3 }, { size: 4 }]);

    expect(projects[0].enrollments[1].role).toBeUndefined();
    expect(projects[1].enrollments[1].role).toBe(ProjectRole.Admin);
    expect(projects[1].enrollments[2].role).toBeUndefined();
  });

  it('should build pending requests without a sender and invitations sent by the leader', () => {
    const { projects } = build([
      { requests: ['fanaroJose'], invitations: ['beniaSol'] },
    ]);

    const [, request, invitation] = projects[0].enrollments;
    expect(request.requestState).toBe(RequestState.Pending);
    expect(request.senderId).toBeUndefined();
    expect(invitation.requestState).toBe(RequestState.Pending);
    expect(invitation.senderId).toBe(users['rizzoJuan'].id);
  });

  it('should create one favorite per user that favorited the project', () => {
    const { projects, favorites } = build([
      { favoritedBy: ['rizzoJuan', 'villaCamila'] },
    ]);

    expect(favorites.map((f) => [f.projectId, f.userId])).toEqual([
      [projects[0].id, 1],
      [projects[0].id, 2],
    ]);
  });

  it('should reject a project that repeats a user between members and requests', () => {
    expect(() =>
      build([
        { leader: 'rizzoJuan', size: 2, offset: 0, requests: ['villaCamila'] },
      ]),
    ).toThrow('Seed project "Project 0" repeats a user');
  });

  it('should reject a request and an invitation for the same user', () => {
    expect(() =>
      build([{ requests: ['fanaroJose'], invitations: ['fanaroJose'] }]),
    ).toThrow('repeats a user');
  });

  it('should reject a leader that is also requesting to join', () => {
    expect(() => build([{ requests: ['rizzoJuan'] }])).toThrow(
      'repeats a user',
    );
  });
});
