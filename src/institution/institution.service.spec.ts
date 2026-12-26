import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { DbException } from '../utils/exceptions/exceptions';
import { SerializationModule } from '../utils/serialization/serialization.module';
import { InstitutionCreateDto } from './dtos/institution.create.dto';
import { Institution } from './institution.entity';
import { InstitutionService } from './institution.service';

describe('InstitutionService', () => {
  let service: InstitutionService;
  const institutionRepositoryMock = {
    find: jest.fn(),
    findOne: jest.fn(),
    save: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [SerializationModule],
      providers: [
        InstitutionService,
        {
          provide: getRepositoryToken(Institution),
          useValue: institutionRepositoryMock,
        },
        {
          provide: PinoLogger,
          useValue: { debug: jest.fn(), setContext: jest.fn() },
        },
      ],
    }).compile();

    service = module.get<InstitutionService>(InstitutionService);
  });

  afterEach(() => {
    institutionRepositoryMock.find.mockReset();
    institutionRepositoryMock.findOne.mockReset();
    institutionRepositoryMock.save.mockReset();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
  describe('find all method', () => {
    describe('when find returns an empty array', () => {
      it('should return an empty array', async () => {
        institutionRepositoryMock.find.mockResolvedValue([]);
        const institutions = await service.find({});
        expect(institutions).toEqual([]);
        expect(institutionRepositoryMock.find).toHaveBeenCalledTimes(1);
      });
    });

    describe('when an exception is thrown by the repository method', () => {
      it('should throw a db exception', async () => {
        institutionRepositoryMock.find.mockRejectedValue(new Error());
        await service.find({}).catch((error) => {
          expect(error).toBeInstanceOf(DbException);
          expect(error.response).toBe(
            'Ocurrió un error inesperado en el servidor',
          );
        });
        expect(institutionRepositoryMock.find).toHaveBeenCalledTimes(1);
        expect.assertions(3);
      });
    });
  });

  describe('create method', () => {
    it('should save only the explicit create DTO fields', async () => {
      const createDto = {
        name: 'New institution',
        abbreviation: 'NI',
        id: 1,
        facilities: [{ id: 1, name: 'Injected facility' }],
      } as unknown as InstitutionCreateDto;
      institutionRepositoryMock.findOne.mockResolvedValue(null);
      institutionRepositoryMock.save.mockImplementation(
        (institution: Partial<Institution>) => Promise.resolve(institution),
      );

      await service.create(createDto);

      expect(institutionRepositoryMock.save).toHaveBeenCalledWith({
        name: 'New institution',
        abbreviation: 'NI',
        web: undefined,
      });
    });
  });
});
