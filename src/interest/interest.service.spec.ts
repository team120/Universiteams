import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { DbException } from '../utils/exceptions/exceptions';
import { SerializationModule } from '../utils/serialization/serialization.module';
import { InterestCreateDto } from './dtos/interest.create.dto';
import { Interest } from './interest.entity';
import { InterestService } from './interest.service';

describe('InterestService', () => {
  let service: InterestService;
  const interestRepositoryMock = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn((interest: Partial<Interest>) => interest as Interest),
    save: jest.fn(),
    manager: { transaction: jest.fn() },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [SerializationModule],
      providers: [
        InterestService,
        {
          provide: getRepositoryToken(Interest),
          useValue: interestRepositoryMock,
        },
        {
          provide: PinoLogger,
          useValue: { debug: jest.fn(), setContext: jest.fn() },
        },
      ],
    }).compile();

    service = module.get<InterestService>(InterestService);
  });

  afterEach(() => {
    interestRepositoryMock.find.mockReset();
    interestRepositoryMock.findOne.mockReset();
    interestRepositoryMock.create.mockClear();
    interestRepositoryMock.save.mockReset();
    interestRepositoryMock.manager.transaction.mockReset();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('find all method', () => {
    describe('when find returns an empty array', () => {
      it('should return an empty array', async () => {
        interestRepositoryMock.find.mockResolvedValue([]);
        const interests = await service.find({});
        expect(interests).toEqual([]);
        expect(interestRepositoryMock.find).toHaveBeenCalledTimes(1);
      });
    });

    describe('when an exception is thrown by the repository method', () => {
      it('should throw a db exception', async () => {
        interestRepositoryMock.find.mockRejectedValue(new Error());
        await service.find({}).catch((error) => {
          expect(error).toBeInstanceOf(DbException);
          expect(error.response).toBe(
            'Ocurrió un error inesperado en el servidor',
          );
        });
        expect(interestRepositoryMock.find).toHaveBeenCalledTimes(1);
        expect.assertions(3);
      });
    });
  });

  describe('delete method', () => {
    it('should remove project and user links before deleting the interest', async () => {
      const manager = { query: jest.fn(), delete: jest.fn() };
      interestRepositoryMock.findOne.mockResolvedValue({ id: 5 });
      interestRepositoryMock.manager.transaction.mockImplementation((cb) =>
        cb(manager),
      );
      await service.delete(5);
      const queries = manager.query.mock.calls.map((c) => c[0]);
      expect(queries).toHaveLength(2);
      expect(queries[0]).toContain('project_interest');
      expect(queries[1]).toContain('user_interest');
      expect(manager.delete).toHaveBeenCalledWith(Interest, 5);
    });
  });

  describe('create method', () => {
    it('should save only the name from the create DTO', async () => {
      const name = 'New interest';
      const createDto = {
        name,
        id: 1,
        verified: true,
        users: [{ id: 1 }],
        projects: [{ id: 1 }],
      } as unknown as InterestCreateDto;
      interestRepositoryMock.findOne.mockResolvedValue(null);
      interestRepositoryMock.save.mockResolvedValue({ id: 2, name });

      await service.create(createDto);

      expect(interestRepositoryMock.create).toHaveBeenCalledWith({ name });
      expect(interestRepositoryMock.save).toHaveBeenCalledWith({ name });
    });
  });
});
