import { Inject, Injectable } from '@nestjs/common';
import {
  CURRENT_DATE_SERVICE,
  ICurrentDateService,
} from '../../utils/current-date';
import { mergeSourceProjects, scrapedProjectProblems } from '../domain/merge';
import { Overrides } from '../domain/scraped-project';
import {
  PROJECT_SOURCES,
  ProjectSource,
  SCRAPED_PROJECT_REPOSITORY,
  ScrapedProjectRepository,
  SyncResult,
} from './ports';

export const INGESTION_OVERRIDES = Symbol('INGESTION_OVERRIDES');

export interface IngestionResult extends SyncResult {
  projects: number;
  perSource: Record<string, number>;
}

@Injectable()
export class IngestProjectsUseCase {
  constructor(
    @Inject(PROJECT_SOURCES) private readonly sources: ProjectSource[],
    @Inject(SCRAPED_PROJECT_REPOSITORY)
    private readonly repository: ScrapedProjectRepository,
    @Inject(CURRENT_DATE_SERVICE)
    private readonly currentDate: ICurrentDateService,
    @Inject(INGESTION_OVERRIDES)
    private readonly appliedOverrides: Overrides,
  ) {}

  // Reads every source, then stores the result. Nothing is stored unless every source could be
  // read and every project is complete: a half-read source would take its projects down
  async execute(): Promise<IngestionResult> {
    const perSource: Record<string, number> = {};
    const found = [];
    // One source at a time: some sources are on the same server, which must be read slowly
    for (const source of this.sources) {
      const projects = await source.fetchProjects();
      if (projects.length === 0) {
        throw new Error(`${source.name} (${source.id}) lists no projects`);
      }
      perSource[source.id] = projects.length;
      found.push(projects);
    }

    const sourceNames = Object.fromEntries(
      this.sources.map(({ id, name }) => [id, name]),
    );
    const projects = mergeSourceProjects(
      found,
      this.appliedOverrides,
      this.currentDate.get(),
    ).map((project) => ({
      ...project,
      sources: project.sources.map((source) => ({
        ...source,
        name: sourceNames[source.id],
      })),
    }));
    const problems = scrapedProjectProblems(projects);
    if (problems.length > 0) {
      throw new Error(`Nothing was stored:\n${problems.join('\n')}`);
    }

    const result = await this.repository.sync(projects);
    return { projects: projects.length, perSource, ...result };
  }
}
