// A project as its university publishes it. Only who directs it is named: never add the team's
// members (the lists include students) or the abstract (published without a licence)
export interface NamedUnit {
  name: string;
  abbreviation: string;
  web?: string;
}

// What one source says about one project. A source that lacks a field leaves it out, and the
// merge takes it from another source of the same institution
export interface SourceProject {
  sourceId: string;
  // Where this project can be read in the source: its own page or file when it has one
  url: string;
  institution: NamedUnit;
  // Normalized, so the same project has the same code in every source
  code: string;
  title: string;
  director: string;
  coDirector?: string;
  facility: NamedUnit;
  department?: NamedUnit;
  // YYYY-MM-DD
  startDate: string;
  endDate: string;
}

export interface ProjectSourceReference {
  id: string;
  // Who publishes the source
  name?: string;
  url: string;
  // The day the source was read (YYYY-MM-DD)
  readOn: string;
}

export interface ScrapedProject {
  institution: NamedUnit;
  code: string;
  title: string;
  director: string;
  coDirector?: string;
  facility: NamedUnit;
  department: NamedUnit;
  startDate: string;
  endDate: string;
  // The most specific source first
  sources: ProjectSourceReference[];
}

export interface Overrides {
  // Codes that must not be published, e.g. because a director asked for it
  remove: string[];
  // Fields to fix, by code
  correct: Record<string, Partial<Pick<ScrapedProject, 'title' | 'director'>>>;
}
