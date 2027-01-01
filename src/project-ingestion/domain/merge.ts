import { sentenceCase } from './normalizers';
import { Overrides, ScrapedProject, SourceProject } from './scraped-project';

const keyOf = ({
  institution,
  code,
}: Pick<SourceProject, 'institution' | 'code'>) =>
  `${institution.name}|${code}`;

// Joins what the sources say about each project, by institution and code. `perSource` goes from
// the most general source to the most specific, whose data wins where both have it
export const mergeSourceProjects = (
  perSource: SourceProject[][],
  overrides: Overrides,
  readOn: string,
): ScrapedProject[] => {
  const projects = new Map<string, ScrapedProject>();
  for (const sourceProjects of perSource) {
    const seen = new Set<string>();
    for (const found of sourceProjects) {
      const key = keyOf(found);
      if (seen.has(key)) {
        throw new Error(`${found.code} is repeated in ${found.sourceId}`);
      }
      seen.add(key);
      const known = projects.get(key);
      const department = found.department ?? known?.department;
      if (!department) {
        throw new Error(`No source tells the department of ${found.code}`);
      }
      const coDirector = found.coDirector ?? known?.coDirector;
      projects.set(key, {
        institution: found.institution,
        code: found.code,
        title: sentenceCase(found.title),
        director: found.director,
        ...(coDirector && { coDirector }),
        facility: found.facility,
        department,
        startDate: found.startDate,
        endDate: found.endDate,
        sources: [
          { id: found.sourceId, url: found.url, readOn },
          ...(known?.sources ?? []),
        ],
      });
    }
  }
  return [...projects.values()]
    .filter(({ code }) => !overrides.remove.includes(code))
    .map((project) => ({ ...project, ...overrides.correct[project.code] }))
    .sort(
      (a, b) =>
        a.facility.name.localeCompare(b.facility.name, 'es') ||
        a.code.localeCompare(b.code, 'es'),
    );
};

// One line per problem; a run with problems stores nothing
export const scrapedProjectProblems = (
  projects: ScrapedProject[],
): string[] => {
  const problems: string[] = [];
  const isDate = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value);
    return !isNaN(date.getTime()) && date.toISOString().startsWith(value);
  };
  for (const project of projects) {
    const report = (problem: string) =>
      problems.push(`${project.code}: ${problem}`);
    if (!project.code) report('no code');
    if (!project.title) report('no title');
    if (!project.director) report('no director');
    if (!isDate(project.startDate)) report('startDate is not a date');
    if (!isDate(project.endDate)) report('endDate is not a date');
    if (project.endDate < project.startDate) report('ends before it starts');
    if (!project.sources.every(({ url }) => /^https?:\/\/\S+$/.test(url))) {
      report('no http(s) source URL');
    }
  }
  return problems;
};
