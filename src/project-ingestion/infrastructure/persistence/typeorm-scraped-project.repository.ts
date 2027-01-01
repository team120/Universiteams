import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  DataSource,
  DeepPartial,
  EntityManager,
  EntityTarget,
  FindOptionsWhere,
} from 'typeorm';
import { Facility } from '../../../facility/facility.entity';
import { Institution } from '../../../institution/institution.entity';
import { ProjectSource } from '../../../project/project-source.entity';
import {
  Project,
  ProjectOrigin,
  ProjectType,
} from '../../../project/project.entity';
import { ResearchDepartment } from '../../../research-department/department.entity';
import { ScrapedProjectRepository, SyncResult } from '../../application/ports';
import { NamedUnit, ScrapedProject } from '../../domain/scraped-project';

// Stores scraped projects in the tables of the native ones, marked with their origin, so one
// list, search and set of filters serves both
@Injectable()
export class TypeOrmScrapedProjectRepository implements ScrapedProjectRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async sync(projects: ScrapedProject[]): Promise<SyncResult> {
    const result = await this.dataSource.transaction(async (manager) => {
      // One run at a time
      await manager.query(
        `SELECT pg_advisory_xact_lock(hashtext('project-ingestion'))`,
      );
      const departments = new DepartmentDirectory(manager);
      const stored = await manager.find(Project, {
        where: { origin: ProjectOrigin.Scraped },
        withDeleted: true,
        select: { id: true, externalCode: true, logicalDeleteDate: true },
      });
      const storedByCode = new Map(
        stored.map((project) => [project.externalCode, project]),
      );

      let created = 0;
      for (const scraped of projects) {
        const known = storedByCode.get(scraped.code);
        storedByCode.delete(scraped.code);
        if (!known) created++;
        const project = await manager.save(
          manager.create(Project, {
            ...(known && { id: known.id }),
            name: scraped.title,
            origin: ProjectOrigin.Scraped,
            type: ProjectType.Formal,
            externalCode: scraped.code,
            startDate: scraped.startDate,
            endDate: scraped.endDate,
            director: scraped.director,
            coDirector: scraped.coDirector ?? null,
            // Listed again after it was taken down
            logicalDeleteDate: null,
            researchDepartments: [await departments.of(scraped)],
          }),
        );
        await manager.delete(ProjectSource, { project: { id: project.id } });
        await manager.insert(
          ProjectSource,
          scraped.sources.map((source, position) => ({
            project: { id: project.id },
            sourceId: source.id,
            name: source.name ?? source.id,
            url: source.url,
            readOn: source.readOn,
            position,
          })),
        );
      }

      const missing = [...storedByCode.values()].filter(
        ({ logicalDeleteDate }) => !logicalDeleteDate,
      );
      if (missing.length > 0) {
        await manager.softDelete(
          Project,
          missing.map(({ id }) => id),
        );
      }
      return {
        created,
        updated: projects.length - created,
        removed: missing.length,
      };
    });

    // So the search finds the new projects now, not at the next scheduled refresh
    await this.dataSource.query(
      'REFRESH MATERIALIZED VIEW project_search_index',
    );
    await this.dataSource.query('REFRESH MATERIALIZED VIEW unique_words');
    return result;
  }
}

// Finds the department of each project, adding the institutions, facilities and departments
// that aren't stored yet
class DepartmentDirectory {
  private readonly found = new Map<string, Promise<{ id: number }>>();

  constructor(private readonly manager: EntityManager) {}

  async of({ institution, facility, department }: ScrapedProject) {
    const institutionId = (
      await this.once(institution.name, () =>
        this.findOrCreate(Institution, { name: institution.name }, institution),
      )
    ).id;
    const facilityId = (
      await this.once(`${institution.name}|${facility.name}`, () =>
        this.findOrCreate(
          Facility,
          { name: facility.name, institution: { id: institutionId } },
          facility,
        ),
      )
    ).id;
    const { id } = await this.once(
      `${institution.name}|${facility.name}|${department.name}`,
      () =>
        this.findOrCreate(
          ResearchDepartment,
          { name: department.name, facility: { id: facilityId } },
          department,
        ),
    );
    return { id } as ResearchDepartment;
  }

  private once(key: string, find: () => Promise<{ id: number }>) {
    if (!this.found.has(key)) this.found.set(key, find());
    return this.found.get(key);
  }

  private async findOrCreate<
    Unit extends Institution | Facility | ResearchDepartment,
  >(
    entity: EntityTarget<Unit>,
    where: FindOptionsWhere<Unit> & DeepPartial<Unit>,
    unit: NamedUnit,
  ): Promise<{ id: number }> {
    const repository = this.manager.getRepository(entity);
    const stored = await repository.findOne({ where, withDeleted: true });
    if (stored) return stored;
    return repository.save(
      repository.create({
        ...where,
        abbreviation: unit.abbreviation,
        web: unit.web ?? null,
      }),
    );
  }
}
