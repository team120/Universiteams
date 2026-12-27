import { HttpStatus } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Favorite } from '../favorite/favorite.entity';
import { CURRENT_DATE_SERVICE } from '../utils/current-date';
import { CurrentDateServiceMock } from '../utils/current-date.mock';
import {
  BadRequest,
  DbException,
  Forbidden,
  NotFound,
} from '../utils/exceptions/exceptions';
import { SerializationModule } from '../utils/serialization/serialization.module';
import { Project, ProjectLanguage, ProjectType } from './project.entity';
import { QueryCreator } from './project.query.creator';
import { ProjectService } from './project.service';
import {
  Enrollment,
  ProjectRole,
  RequestState,
} from '../enrollment/enrollment.entity';
import { User } from '../user/user.entity';
import { ResearchDepartment } from '../research-department/department.entity';
import { Interest } from '../interest/interest.entity';
import { getQueueToken } from '@nestjs/bull';
import { emailQueueProcessor } from '../email/email.processor';
import { In, IsNull, Not, QueryFailedError } from 'typeorm';

describe('ProjectService', () => {
  let service: ProjectService;
  const getOneMock = { getOne: jest.fn() };
  const queryCreatorMock = {
    findOne: jest.fn().mockReturnValue(getOneMock),
  };
  const currentDateServiceMock = new CurrentDateServiceMock('2022-01-01');
  // Transaction manager used by the enrollment state changes
  const managerMock = {
    findOne: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    increment: jest.fn(),
    decrement: jest.fn(),
  };
  // Transaction used by create: each entity gets its own repository mock
  const createRepositoryMocks = new Map<unknown, Record<string, jest.Mock>>([
    [User, { findOne: jest.fn() }],
    [Project, { findOne: jest.fn(), save: jest.fn() }],
    [ResearchDepartment, { findOne: jest.fn() }],
    [Interest, { findOne: jest.fn() }],
    [Enrollment, { save: jest.fn() }],
  ]);
  const queryRunnerMock = {
    startTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    rollbackTransaction: jest.fn(),
    release: jest.fn(),
    manager: {
      getRepository: jest.fn((entity: unknown) =>
        createRepositoryMocks.get(entity),
      ),
    },
  };
  const projectRepositoryMock = {
    findOne: jest.fn(),
    save: jest.fn(),
    manager: {
      transaction: jest.fn((work: (manager: unknown) => unknown) =>
        work(managerMock),
      ),
      connection: { createQueryRunner: jest.fn(() => queryRunnerMock) },
    },
  };
  // Manager enrollment lookup selects its id and role through a query builder
  const adminQueryBuilderMock = {
    select: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getOne: jest.fn().mockResolvedValue({
      id: 99,
      role: ProjectRole.Leader,
    }),
  };
  const enrollmentRepositoryMock = {
    find: jest.fn(),
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(() => adminQueryBuilderMock),
    manager: managerMock,
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProjectService,
        {
          provide: getRepositoryToken(Project),
          useValue: projectRepositoryMock,
        },
        {
          provide: getRepositoryToken(Favorite),
          useValue: {},
        },
        {
          provide: getRepositoryToken(User),
          useValue: {},
        },
        {
          provide: getRepositoryToken(Enrollment),
          useValue: enrollmentRepositoryMock,
        },
        {
          provide: getRepositoryToken(ResearchDepartment),
          useValue: {},
        },
        {
          provide: getRepositoryToken(Interest),
          useValue: {},
        },
        {
          provide: getQueueToken(emailQueueProcessor),
          useValue: {},
        },
        {
          provide: PinoLogger,
          useValue: { debug: jest.fn(), setContext: jest.fn() },
        },
        {
          provide: QueryCreator,
          useValue: queryCreatorMock,
        },
        { provide: CURRENT_DATE_SERVICE, useValue: currentDateServiceMock },
      ],
      imports: [SerializationModule],
    }).compile();

    service = module.get<ProjectService>(ProjectService);
  });

  afterEach(() => {
    getOneMock.getOne.mockReset();
    Object.values(managerMock).forEach((mock) => mock.mockReset());
    projectRepositoryMock.findOne.mockReset();
    projectRepositoryMock.save.mockReset();
    adminQueryBuilderMock.getOne
      .mockReset()
      .mockResolvedValue({ id: 99, role: ProjectRole.Leader });
    enrollmentRepositoryMock.find.mockReset();
    enrollmentRepositoryMock.findOne.mockReset();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findOne', () => {
    describe('when no project is found', () => {
      it('should throw a NotFound exception', async () => {
        const noMatchingId = 155;
        getOneMock.getOne.mockResolvedValue(undefined);
        await service.findOne(noMatchingId).catch((error) => {
          expect(error).toBeInstanceOf(NotFound);
          expect(error.response).toBe('El ID no coincide con ningún proyecto');
        });
        expect.assertions(2);
      });
    });

    describe('when an exception is thrown by repository method', () => {
      it('should re-trow a db exception', async () => {
        getOneMock.getOne.mockRejectedValue(new Error());
        const anyId = 155;
        await service.findOne(anyId).catch((error) => {
          expect(error).toBeInstanceOf(DbException);
          expect(error.response).toBe(
            'Ocurrió un error inesperado en el servidor',
          );
        });
        expect.assertions(2);
      });
    });
  });

  describe('create', () => {
    const createDto = {
      name: 'Proyecto nuevo',
      type: ProjectType.Informal,
      language: ProjectLanguage.SPANISH,
      interestsIds: [1],
      researchDepartmentsIds: [1],
    };
    const uniqueViolationOn = (table: string) =>
      new QueryFailedError('INSERT', [], { code: '23505', table } as never);

    beforeEach(() => {
      createRepositoryMocks.get(User).findOne.mockResolvedValue({ id: 1 });
      // The name check passes: no project has the name yet
      createRepositoryMocks.get(Project).findOne.mockResolvedValue(null);
      createRepositoryMocks
        .get(ResearchDepartment)
        .findOne.mockResolvedValue({ id: 1 });
      createRepositoryMocks.get(Interest).findOne.mockResolvedValue({ id: 1 });
    });

    afterEach(() => {
      createRepositoryMocks.forEach((repository) =>
        Object.values(repository).forEach((mock) => mock.mockReset()),
      );
    });

    describe('when a concurrent create takes the name after the check', () => {
      it('should throw the taken name BadRequest and roll back', async () => {
        createRepositoryMocks
          .get(Project)
          .save.mockRejectedValue(uniqueViolationOn('project'));

        await service.create(createDto, { id: 1 } as never).catch((error) => {
          expect(error).toBeInstanceOf(BadRequest);
          expect(error.response).toBe(
            'Ya existe un proyecto con el mismo nombre, por favor elige otro nombre',
          );
        });
        expect(queryRunnerMock.rollbackTransaction).toHaveBeenCalled();
        expect.assertions(3);
      });
    });

    describe('when a unique violation comes from another table', () => {
      it('should throw a db exception', async () => {
        createRepositoryMocks
          .get(Project)
          .save.mockRejectedValue(
            uniqueViolationOn('project_interests_interest'),
          );

        await service.create(createDto, { id: 1 } as never).catch((error) => {
          expect(error).toBeInstanceOf(DbException);
        });
        expect.assertions(1);
      });
    });
  });

  describe('update', () => {
    const leader = { id: 1 } as never;
    const uniqueViolationOn = (table: string) =>
      new QueryFailedError('UPDATE', [], { code: '23505', table } as never);

    beforeEach(() => {
      projectRepositoryMock.findOne.mockImplementation(({ where }) =>
        // The project being renamed exists; no project has the new name yet
        Promise.resolve(where.id === 1 ? { id: 1, name: 'Proyecto' } : null),
      );
      enrollmentRepositoryMock.findOne.mockResolvedValue({
        id: 1,
        role: ProjectRole.Leader,
        requestState: RequestState.Accepted,
      });
    });

    describe('when the name check looks for a taken name', () => {
      it('should include deleted projects, which keep their names', async () => {
        projectRepositoryMock.save.mockResolvedValue({ id: 1 });

        await service.update(1, { name: 'Proyecto nuevo' }, leader);

        expect(projectRepositoryMock.findOne).toHaveBeenCalledWith({
          where: { name: 'Proyecto nuevo' },
          withDeleted: true,
        });
      });
    });

    describe('when a concurrent change takes the name after the check', () => {
      it('should throw the taken name BadRequest', async () => {
        projectRepositoryMock.save.mockRejectedValue(
          uniqueViolationOn('project'),
        );

        await service
          .update(1, { name: 'Proyecto nuevo' }, leader)
          .catch((error) => {
            expect(error).toBeInstanceOf(BadRequest);
            expect(error.response).toBe(
              'Ya existe un proyecto con el mismo nombre, por favor elige otro nombre',
            );
          });
        expect.assertions(2);
      });
    });

    describe('when a unique violation comes from another table', () => {
      it('should throw a db exception', async () => {
        projectRepositoryMock.save.mockRejectedValue(
          uniqueViolationOn('project_interests_interest'),
        );

        await service
          .update(1, { name: 'Proyecto nuevo' }, leader)
          .catch((error) => {
            expect(error).toBeInstanceOf(DbException);
          });
        expect.assertions(1);
      });
    });
  });

  // A concurrent call already changed the enrollment: the conditional update
  // or delete matches no row, so no counter must change
  describe('when a concurrent call changes the enrollment first', () => {
    const currentUser = {
      id: 2,
      user: 'Camila Villa',
      email: 'user2@example.com',
      isEmailVerified: true,
      systemRole: 'admin',
    } as never;
    const pendingEnrollment = (senderId: number | null) => ({
      id: 10,
      requestState: RequestState.Pending,
      senderId,
    });
    const expectNoCounterChange = () => {
      expect(managerMock.increment).not.toHaveBeenCalled();
      expect(managerMock.decrement).not.toHaveBeenCalled();
    };

    beforeEach(() => {
      projectRepositoryMock.findOne.mockResolvedValue({ id: 1 });
      adminQueryBuilderMock.getOne.mockResolvedValue({
        id: 99,
        role: ProjectRole.Leader,
      });
      managerMock.update.mockResolvedValue({ affected: 0 });
      managerMock.delete.mockResolvedValue({ affected: 0 });
    });

    it('should not count an approved request twice', async () => {
      managerMock.findOne.mockResolvedValue(pendingEnrollment(null));

      await expect(
        service.manageEnrollRequest(1, 8, currentUser, {}, 'approve'),
      ).rejects.toBeInstanceOf(BadRequest);
      expectNoCounterChange();
    });

    it('should not count an accepted invitation twice', async () => {
      managerMock.findOne.mockResolvedValue(pendingEnrollment(2));

      await expect(
        service.manageEnrollInvitation(1, currentUser, {}, 'accept'),
      ).rejects.toBeInstanceOf(BadRequest);
      expectNoCounterChange();
    });

    it('should not count a canceled invitation twice', async () => {
      managerMock.findOne.mockResolvedValue(pendingEnrollment(2));

      await expect(
        service.cancelEnrollInvitation(1, 8, currentUser),
      ).rejects.toBeInstanceOf(BadRequest);
      expectNoCounterChange();
    });

    it('should not count a canceled request twice', async () => {
      managerMock.findOne.mockResolvedValue(pendingEnrollment(null));

      await expect(
        service.cancelEnrollRequest(1, currentUser),
      ).rejects.toBeInstanceOf(BadRequest);
      expectNoCounterChange();
    });

    it('should not count a kick twice', async () => {
      managerMock.findOne.mockResolvedValue({
        id: 10,
        requestState: RequestState.Accepted,
        senderId: null,
      });

      await expect(
        service.kickUser(1, 8, currentUser, {}),
      ).rejects.toBeInstanceOf(BadRequest);
      expectNoCounterChange();
    });

    it('should not count an unenrollment twice', async () => {
      managerMock.findOne.mockResolvedValue({
        id: 10,
        requestState: RequestState.Accepted,
        senderId: null,
      });

      await expect(service.unenroll(1, currentUser, {})).rejects.toBeInstanceOf(
        BadRequest,
      );
      expectNoCounterChange();
    });
  });

  describe('when creating an enrollment for a user', () => {
    it('should lock the invited user so concurrent invitations run one at a time', async () => {
      const currentUser = { id: 2 } as never;
      projectRepositoryMock.findOne.mockResolvedValue({ id: 1, name: 'P' });
      adminQueryBuilderMock.getOne.mockResolvedValue({
        id: 99,
        role: ProjectRole.Leader,
      });
      managerMock.findOne.mockResolvedValue(null);

      await service
        .createEnrollInvitation(1, 8, currentUser, {})
        .catch(() => undefined);

      expect(managerMock.findOne).toHaveBeenCalledWith(
        User,
        expect.objectContaining({
          where: { id: 8 },
          lock: { mode: 'pessimistic_write' },
        }),
      );
    });

    it('should only accept admins whose enrollment is accepted', async () => {
      projectRepositoryMock.findOne.mockResolvedValue({ id: 1, name: 'P' });
      adminQueryBuilderMock.getOne.mockResolvedValue(null);

      await service
        .createEnrollInvitation(1, 8, { id: 2 } as never, {})
        .catch(() => undefined);

      expect(adminQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        'enrollment.role IN (:...roles)',
        { roles: [ProjectRole.Admin, ProjectRole.Leader] },
      );
      expect(adminQueryBuilderMock.andWhere).toHaveBeenCalledWith(
        'enrollment.requestState = :acceptedState',
        { acceptedState: RequestState.Accepted },
      );
    });
  });

  describe('getEnrollInvitations', () => {
    const currentUser = { id: 2 } as never;
    beforeEach(() => {
      projectRepositoryMock.findOne.mockResolvedValue({ id: 1 });
    });

    describe('when the current user is an admin', () => {
      it('should find only pending and declined invitations', async () => {
        adminQueryBuilderMock.getOne.mockResolvedValue({
          id: 99,
          role: ProjectRole.Leader,
        });
        enrollmentRepositoryMock.find.mockResolvedValue([]);

        await service.getEnrollInvitations(1, currentUser);

        expect(enrollmentRepositoryMock.find).toHaveBeenCalledWith(
          expect.objectContaining({
            where: {
              project: { id: 1 },
              requestState: In([RequestState.Pending, RequestState.Declined]),
              senderId: Not(IsNull()),
            },
            relations: expect.objectContaining({
              user: expect.any(Object),
              sender: true,
            }),
          }),
        );
      });
    });

    describe('when the current user is not an admin', () => {
      it('should throw Forbidden and not look up the invitations', async () => {
        adminQueryBuilderMock.getOne.mockResolvedValue(null);

        await expect(
          service.getEnrollInvitations(1, currentUser),
        ).rejects.toMatchObject({ status: HttpStatus.FORBIDDEN });
        expect(enrollmentRepositoryMock.find).not.toHaveBeenCalled();
      });
    });

    describe('when the project does not exist', () => {
      it('should throw NotFound', async () => {
        projectRepositoryMock.findOne.mockResolvedValue(null);

        await expect(
          service.getEnrollInvitations(1, currentUser),
        ).rejects.toBeInstanceOf(NotFound);
      });
    });
  });

  describe('updateEnrollInvitation', () => {
    const currentUser = { id: 2 } as never;
    beforeEach(() => {
      projectRepositoryMock.findOne.mockResolvedValue({ id: 1 });
      adminQueryBuilderMock.getOne.mockResolvedValue({
        id: 99,
        role: ProjectRole.Leader,
      });
      managerMock.update.mockResolvedValue({ affected: 1 });
    });

    describe('when the invitation is pending', () => {
      it('should change only the invitation message, if still pending', async () => {
        managerMock.findOne.mockResolvedValue({
          id: 10,
          requestState: RequestState.Pending,
          senderId: 2,
        });

        await service.updateEnrollInvitation(1, 8, currentUser, {
          message: 'Nuevo mensaje',
        });

        expect(managerMock.update).toHaveBeenCalledTimes(1);
        expect(managerMock.update).toHaveBeenCalledWith(
          Enrollment,
          { id: 10, requestState: RequestState.Pending },
          { adminMessage: 'Nuevo mensaje' },
        );
      });
    });

    describe.each([
      ['a request from the user', RequestState.Pending, null],
      ['a declined invitation', RequestState.Declined, 2],
      ['an accepted invitation', RequestState.Accepted, 2],
    ])('when the enrollment is %s', (_, requestState, senderId) => {
      it('should throw a BadRequest and not update it', async () => {
        managerMock.findOne.mockResolvedValue({
          id: 10,
          requestState,
          senderId,
        });

        await expect(
          service.updateEnrollInvitation(1, 8, currentUser, {
            message: 'Nuevo mensaje',
          }),
        ).rejects.toThrow('Este usuario no tiene una invitación pendiente');
        expect(managerMock.update).not.toHaveBeenCalled();
      });
    });

    describe('when there is no enrollment', () => {
      it('should throw a BadRequest and not update anything', async () => {
        managerMock.findOne.mockResolvedValue(null);

        await expect(
          service.updateEnrollInvitation(1, 8, currentUser, {}),
        ).rejects.toBeInstanceOf(BadRequest);
        expect(managerMock.update).not.toHaveBeenCalled();
      });
    });

    describe('when the current user is not an admin', () => {
      it('should throw Forbidden and not look up the enrollment', async () => {
        adminQueryBuilderMock.getOne.mockResolvedValue(null);

        await expect(
          service.updateEnrollInvitation(1, 8, currentUser, {}),
        ).rejects.toMatchObject({ status: HttpStatus.FORBIDDEN });
        expect(managerMock.findOne).not.toHaveBeenCalled();
      });
    });
  });

  // Every change locks the enrolled user before reading the enrollment, so a
  // concurrent change (even one that brings the state back, like decline
  // then request) has committed before the state is read
  describe('when changing an enrollment', () => {
    const admin = { id: 2 } as never;
    const enrolledUser = { id: 8 } as never;
    const enrollment = (requestState: RequestState, senderId: number | null) =>
      ({ id: 10, requestState, senderId } as Enrollment);

    beforeEach(() => {
      projectRepositoryMock.findOne.mockResolvedValue({ id: 1 });
      adminQueryBuilderMock.getOne.mockResolvedValue({
        id: 99,
        role: ProjectRole.Leader,
      });
      managerMock.update.mockResolvedValue({ affected: 1 });
      managerMock.delete.mockResolvedValue({ affected: 1 });
    });

    it.each([
      ['kick', 'self', ProjectRole.Admin, ProjectRole.Member, undefined],
      [
        'change role',
        'self',
        ProjectRole.Admin,
        ProjectRole.Member,
        ProjectRole.Leader,
      ],
      ['kick', 'leader', ProjectRole.Admin, ProjectRole.Leader, undefined],
      [
        'change role',
        'leader',
        ProjectRole.Admin,
        ProjectRole.Leader,
        ProjectRole.Member,
      ],
      [
        'kick',
        'another admin',
        ProjectRole.Admin,
        ProjectRole.Admin,
        undefined,
      ],
      [
        'change role',
        'another admin',
        ProjectRole.Admin,
        ProjectRole.Admin,
        ProjectRole.Member,
      ],
      [
        'grant Leader',
        'a member',
        ProjectRole.Admin,
        ProjectRole.Member,
        ProjectRole.Leader,
      ],
    ])(
      'should forbid an Admin from %s for %s',
      async (action, target, callerRole, targetRole, newRole) => {
        const callerId = 7;
        const targetId = target === 'self' ? callerId : 8;
        const admin = { id: callerId } as never;
        adminQueryBuilderMock.getOne.mockResolvedValue({
          id: 99,
          role: callerRole,
        });
        managerMock.findOne.mockImplementation(async (entity: unknown) =>
          entity === User
            ? { id: targetId }
            : {
                id: 10,
                role: targetRole,
                requestState: RequestState.Accepted,
                senderId: null,
              },
        );

        const change =
          action === 'kick'
            ? service.kickUser(1, targetId, admin, {})
            : service.changeUserRole(1, targetId, admin, {
                role: newRole ?? ProjectRole.Member,
              });

        await expect(change).rejects.toBeInstanceOf(Forbidden);
        expect(managerMock.update).not.toHaveBeenCalled();
        expect(managerMock.decrement).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['kick an Admin', ProjectRole.Admin, undefined],
      ['grant Admin to a Member', ProjectRole.Member, ProjectRole.Admin],
    ])('should let the Leader %s', async (action, targetRole, newRole) => {
      const leader = { id: 2 } as never;
      adminQueryBuilderMock.getOne.mockResolvedValue({
        id: 99,
        role: ProjectRole.Leader,
      });
      managerMock.findOne.mockImplementation(async (entity: unknown) =>
        entity === User
          ? { id: 8 }
          : {
              id: 10,
              role: targetRole,
              requestState: RequestState.Accepted,
              senderId: null,
            },
      );

      const change =
        action === 'kick an Admin'
          ? service.kickUser(1, 8, leader, {})
          : service.changeUserRole(1, 8, leader, {
              role: newRole ?? ProjectRole.Member,
            });

      await expect(change).resolves.toBeUndefined();
      expect(managerMock.update).toHaveBeenCalledWith(
        Enrollment,
        { id: 10, requestState: RequestState.Accepted },
        action === 'kick an Admin'
          ? { requestState: RequestState.Kicked, adminMessage: undefined }
          : { role: ProjectRole.Admin },
      );
    });

    it('should forbid the Leader from granting Leader to a Member', async () => {
      const leader = { id: 2 } as never;
      adminQueryBuilderMock.getOne.mockResolvedValue({
        id: 99,
        role: ProjectRole.Leader,
      });
      managerMock.findOne.mockImplementation(async (entity: unknown) =>
        entity === User
          ? { id: 8 }
          : {
              id: 10,
              role: ProjectRole.Member,
              requestState: RequestState.Accepted,
              senderId: null,
            },
      );

      await expect(
        service.changeUserRole(1, 8, leader, { role: ProjectRole.Leader }),
      ).rejects.toBeInstanceOf(Forbidden);
      expect(managerMock.update).not.toHaveBeenCalled();
    });

    it.each([
      [
        'approve a request',
        enrollment(RequestState.Pending, null),
        () => service.manageEnrollRequest(1, 8, admin, {}, 'approve'),
      ],
      [
        'accept an invitation',
        enrollment(RequestState.Pending, 2),
        () => service.manageEnrollInvitation(1, enrolledUser, {}, 'accept'),
      ],
      [
        'decline an invitation',
        enrollment(RequestState.Pending, 2),
        () => service.manageEnrollInvitation(1, enrolledUser, {}, 'decline'),
      ],
      [
        'update an invitation',
        enrollment(RequestState.Pending, 2),
        () => service.updateEnrollInvitation(1, 8, admin, {}),
      ],
      [
        'cancel an invitation',
        enrollment(RequestState.Pending, 2),
        () => service.cancelEnrollInvitation(1, 8, admin),
      ],
      [
        'update a request',
        enrollment(RequestState.Pending, null),
        () => service.updateEnrollRequest(1, enrolledUser, {}),
      ],
      [
        'cancel a request',
        enrollment(RequestState.Pending, null),
        () => service.cancelEnrollRequest(1, enrolledUser),
      ],
      [
        'kick a member',
        enrollment(RequestState.Accepted, null),
        () => service.kickUser(1, 8, admin, {}),
      ],
      [
        'unenroll',
        enrollment(RequestState.Accepted, null),
        () => service.unenroll(1, enrolledUser, {}),
      ],
      [
        'acknowledge a kick',
        enrollment(RequestState.Kicked, null),
        () => service.ackKick(1, enrolledUser),
      ],
      [
        'change the role of a member',
        enrollment(RequestState.Accepted, null),
        () => service.changeUserRole(1, 8, admin, { role: ProjectRole.Admin }),
      ],
    ])(
      'should lock the user before reading the enrollment to %s',
      async (_, currentEnrollment, change) => {
        managerMock.findOne.mockImplementation(async (entity: unknown) =>
          entity === User ? { id: 8 } : currentEnrollment,
        );

        await change();

        const [lockCall, enrollmentCall] = managerMock.findOne.mock.calls;
        expect(lockCall).toEqual([
          User,
          expect.objectContaining({
            where: { id: 8 },
            lock: { mode: 'pessimistic_write' },
          }),
        ]);
        expect(enrollmentCall).toEqual([
          Enrollment,
          expect.objectContaining({
            where: {
              project: { id: 1 },
              user: { id: 8 },
            },
            select: {
              id: true,
              requestState: true,
              senderId: true,
              role: true,
            },
          }),
        ]);
      },
    );
  });
});
