import { mergeSourceProjects, scrapedProjectProblems } from './merge';
import { SourceProject } from './scraped-project';

const institution = {
  name: 'Universidad Tecnológica Nacional',
  abbreviation: 'UTN',
};
const facility = { name: 'Regional San Nicolás', abbreviation: 'FRSN' };
const materials = { name: 'Materiales', abbreviation: 'MA' };
const noOverrides = { remove: [], correct: {} };

const general: SourceProject = {
  sourceId: 'general',
  url: 'https://general/list',
  institution,
  code: 'MATCSN8652',
  title: 'VALORIZACIÓN DE CENIZAS',
  director: 'Gisela Pelozo',
  facility,
  department: materials,
  startDate: '2023-04-01',
  endDate: '2026-03-31',
};
const specific: SourceProject = {
  sourceId: 'specific',
  url: 'https://specific/01.pdf',
  institution,
  code: 'MATCSN8652',
  title: 'valorización de cenizas con pta',
  director: 'Gisela Pelozo',
  coDirector: 'Guillermo Campomar',
  facility,
  startDate: '2023-04-01',
  endDate: '2027-03-31',
};

describe('mergeSourceProjects', () => {
  it('should join the sources by code, with the most specific first', () => {
    expect(
      mergeSourceProjects([[general], [specific]], noOverrides, '2027-01-01'),
    ).toEqual([
      {
        institution,
        code: 'MATCSN8652',
        title: 'Valorización de cenizas con PTA',
        director: 'Gisela Pelozo',
        coDirector: 'Guillermo Campomar',
        facility,
        department: materials,
        startDate: '2023-04-01',
        endDate: '2027-03-31',
        sources: [
          {
            id: 'specific',
            url: 'https://specific/01.pdf',
            readOn: '2027-01-01',
          },
          { id: 'general', url: 'https://general/list', readOn: '2027-01-01' },
        ],
      },
    ]);
  });

  it('should keep apart the same code in two institutions', () => {
    const other = {
      ...general,
      institution: { name: 'Otra Universidad', abbreviation: 'OU' },
    };
    expect(
      mergeSourceProjects([[general], [other]], noOverrides, '2027-01-01'),
    ).toHaveLength(2);
  });

  it('should fail when no source tells the department', () => {
    expect(() =>
      mergeSourceProjects([[specific]], noOverrides, '2027-01-01'),
    ).toThrow('No source tells the department of MATCSN8652');
  });

  it('should fail on a code repeated in one source', () => {
    expect(() =>
      mergeSourceProjects([[general, general]], noOverrides, '2027-01-01'),
    ).toThrow('MATCSN8652 is repeated in general');
  });

  it('should apply the removals and corrections', () => {
    expect(
      mergeSourceProjects(
        [[general]],
        { remove: ['MATCSN8652'], correct: {} },
        '2027-01-01',
      ),
    ).toEqual([]);
    const [project] = mergeSourceProjects(
      [[general]],
      { remove: [], correct: { MATCSN8652: { title: 'Otro título' } } },
      '2027-01-01',
    );
    expect(project.title).toBe('Otro título');
  });

  it('should sort by facility and code', () => {
    const inRosario = {
      ...general,
      code: 'A1',
      facility: { name: 'Regional Rosario', abbreviation: 'FRRo' },
    };
    const first = { ...general, code: 'A2' };
    expect(
      mergeSourceProjects(
        [[general, inRosario, first]],
        noOverrides,
        '2027-01-01',
      ).map(({ code }) => code),
    ).toEqual(['A1', 'A2', 'MATCSN8652']);
  });
});

describe('scrapedProjectProblems', () => {
  const [project] = mergeSourceProjects([[general]], noOverrides, '2027-01-01');

  it('should find no problem in a complete project', () => {
    expect(scrapedProjectProblems([project])).toEqual([]);
  });

  it('should tell each problem with its code', () => {
    expect(
      scrapedProjectProblems([
        {
          ...project,
          title: '',
          director: '',
          startDate: '2023-02-30',
          endDate: '2022-01-01',
          sources: [{ id: 'general', url: 'ftp://list', readOn: '2027-01-01' }],
        },
      ]),
    ).toEqual([
      'MATCSN8652: no title',
      'MATCSN8652: no director',
      'MATCSN8652: startDate is not a date',
      'MATCSN8652: ends before it starts',
      'MATCSN8652: no http(s) source URL',
    ]);
  });
});
