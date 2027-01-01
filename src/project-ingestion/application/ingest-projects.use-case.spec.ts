import { ScrapedProject, SourceProject } from '../domain/scraped-project';
import { IngestProjectsUseCase } from './ingest-projects.use-case';
import { ProjectSource, SyncResult } from './ports';

const project: SourceProject = {
  sourceId: 'general',
  url: 'https://general/list',
  institution: {
    name: 'Universidad Tecnológica Nacional',
    abbreviation: 'UTN',
  },
  code: 'MATCSN8652',
  title: 'VALORIZACIÓN DE CENIZAS',
  director: 'Gisela Pelozo',
  facility: { name: 'Regional San Nicolás', abbreviation: 'FRSN' },
  department: { name: 'Materiales', abbreviation: 'MA' },
  startDate: '2023-04-01',
  endDate: '2026-03-31',
};

const source = (id: string, projects: SourceProject[]): ProjectSource => ({
  id,
  name: `Source ${id}`,
  url: `https://${id}/list`,
  fetchProjects: jest.fn(async () => projects),
});

describe('IngestProjectsUseCase', () => {
  const setup = (sources: ProjectSource[]) => {
    const repository = {
      sync: jest.fn<Promise<SyncResult>, [ScrapedProject[]]>(async () => ({
        created: 1,
        updated: 0,
        removed: 2,
      })),
    };
    const useCase = new IngestProjectsUseCase(
      sources,
      repository,
      { get: () => '2027-01-01' },
      { remove: [], correct: {} },
    );
    return { repository, useCase };
  };

  it('should store the merged projects with the name and the read date of each source', async () => {
    const specific = {
      ...project,
      sourceId: 'specific',
      url: 'https://specific/01.pdf',
      endDate: '2027-03-31',
    };
    const { repository, useCase } = setup([
      source('general', [project]),
      source('specific', [specific]),
    ]);

    const result = await useCase.execute();

    expect(repository.sync).toHaveBeenCalledWith([
      expect.objectContaining({
        code: 'MATCSN8652',
        title: 'Valorización de cenizas',
        endDate: '2027-03-31',
        sources: [
          {
            id: 'specific',
            name: 'Source specific',
            url: 'https://specific/01.pdf',
            readOn: '2027-01-01',
          },
          {
            id: 'general',
            name: 'Source general',
            url: 'https://general/list',
            readOn: '2027-01-01',
          },
        ],
      }),
    ]);
    expect(result).toEqual({
      projects: 1,
      perSource: { general: 1, specific: 1 },
      created: 1,
      updated: 0,
      removed: 2,
    });
  });

  it('should store nothing when a source lists no projects', async () => {
    const { repository, useCase } = setup([
      source('general', [project]),
      source('specific', []),
    ]);

    await expect(useCase.execute()).rejects.toThrow('lists no projects');
    expect(repository.sync).not.toHaveBeenCalled();
  });

  it('should store nothing when a source cannot be read', async () => {
    const broken = source('specific', []);
    broken.fetchProjects = async () => {
      throw new Error('Could not read https://specific/list');
    };
    const { repository, useCase } = setup([
      source('general', [project]),
      broken,
    ]);

    await expect(useCase.execute()).rejects.toThrow('Could not read');
    expect(repository.sync).not.toHaveBeenCalled();
  });

  it('should store nothing when a project is incomplete', async () => {
    const { repository, useCase } = setup([
      source('general', [{ ...project, director: '' }]),
    ]);

    await expect(useCase.execute()).rejects.toThrow('MATCSN8652: no director');
    expect(repository.sync).not.toHaveBeenCalled();
  });
});
