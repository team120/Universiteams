import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { QueryFailedError, Repository } from 'typeorm';
import {
  BadRequest,
  DbException,
  FKConstraintException,
  NotFound,
  POSTGRES_FK_CONSTRAINT_ERROR,
} from '../utils/exceptions/exceptions';
import { EntityMapperService } from '../utils/serialization/entity-mapper.service';
import {
  InstitutionCreatedShowDto,
  InstitutionShowDto,
} from './dtos/institution.show.dto';
import { Institution } from './institution.entity';
import { InstitutionFindDto } from './dtos/institution.find.dto';
import { InstitutionCreateDto } from './dtos/institution.create.dto';
import { InstitutionUpdateDto } from './dtos/institution.update.dto';
import { getRelationsFromRequest } from '../utils/relations.find.dto';

const institutionNotFoundError = new NotFound(
  'El ID no coincide con ninguna institución',
);

@Injectable()
export class InstitutionService {
  constructor(
    @InjectRepository(Institution)
    private readonly institutionRepository: Repository<Institution>,
    private readonly entityMapper: EntityMapperService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(InstitutionService.name);
  }

  async find(findOptions: InstitutionFindDto): Promise<InstitutionShowDto[]> {
    this.logger.debug('Find universities and their related departments');
    const relationsRequest = getRelationsFromRequest(findOptions);
    const universities = await this.institutionRepository
      .find({
        take: findOptions.limit,
        skip: findOptions.offset,
        relations: relationsRequest,
      })
      .catch((err: Error) => {
        throw new DbException(err.message, err.stack);
      });
    this.logger.debug('Map universities to dto');
    return this.entityMapper.mapArray(InstitutionShowDto, universities);
  }

  async findById(institutionId: number): Promise<InstitutionShowDto> {
    this.logger.debug('Find institution by id');
    const institution = await this.institutionRepository
      .findOne({
        relations: { facilities: true },
        where: { id: institutionId },
      })
      .catch((err: Error) => {
        throw new DbException(err.message, err.stack);
      });
    if (!institution) {
      throw new NotFound('Institucion no encontrada');
    }
    return this.entityMapper.mapValue(InstitutionShowDto, institution);
  }

  async create(
    createDto: InstitutionCreateDto,
  ): Promise<InstitutionCreatedShowDto> {
    this.logger.debug('Create a new institution');
    const university = {
      name: createDto.name,
      abbreviation: createDto.abbreviation,
      web: createDto.web,
    };
    const existingUniversity = await this.institutionRepository.findOne({
      where: { name: university.name },
    });
    if (existingUniversity) {
      throw new BadRequest('Ya existe una institución con ese nombre');
    }
    const createdUniversity = await this.institutionRepository
      .save(university)
      .catch((err: Error) => {
        throw new DbException(err.message, err.stack);
      });
    return this.entityMapper.mapValue(
      InstitutionCreatedShowDto,
      createdUniversity,
    );
  }

  async delete(institutionId: number): Promise<void> {
    this.logger.debug('Delete an institution');
    const institution = await this.institutionRepository.findOne({
      where: { id: institutionId },
    });
    if (!institution) throw institutionNotFoundError;
    await this.institutionRepository
      .delete(institutionId)
      .catch((error: Error) => {
        if (error instanceof QueryFailedError) {
          if (error.driverError.code == POSTGRES_FK_CONSTRAINT_ERROR) {
            throw new FKConstraintException(
              'No se puede eliminar la institución porque tiene regionales o departamentos asociados',
            );
          }
        }
        throw new DbException(error.message, error.stack);
      });
    this.logger.debug(`Institution #${institution.id} successfully deleted`);
  }

  async update(institutionId: number, institutionDto: InstitutionUpdateDto) {
    this.logger.debug('Update an institution');
    const institution = await this.institutionRepository.findOne({
      where: { id: institutionId },
    });
    if (!institution) throw institutionNotFoundError;
    if (institutionDto.name == null) {
      throw new BadRequest('Ya existe una institución con ese nombre');
    }
    const existingInstitution = await this.institutionRepository.findOne({
      where: { name: institutionDto.name },
    });
    if (existingInstitution) {
      throw new BadRequest('Ya existe una institución con ese nombre');
    }
    const partial: Partial<Institution> = {};
    if (institutionDto.name !== undefined) partial.name = institutionDto.name;
    if (institutionDto.abbreviation !== undefined)
      partial.abbreviation = institutionDto.abbreviation;
    if (institutionDto.web !== undefined) partial.web = institutionDto.web;
    await this.institutionRepository.update(institutionId, partial);
    this.logger.debug(`Institution #${institution.id} successfully updated`);
  }
}
