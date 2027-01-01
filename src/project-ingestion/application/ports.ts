import { ScrapedProject, SourceProject } from '../domain/scraped-project';

// A public list of a university's projects. Adding a university, or another list of one already
// read, is adding an adapter of this port to PROJECT_SOURCES in the module
export interface ProjectSource {
  id: string;
  // Who publishes the list, as shown next to each project
  name: string;
  url: string;
  fetchProjects(): Promise<SourceProject[]>;
}

// Ordered from the most general source to the most specific, whose data wins in the merge
export const PROJECT_SOURCES = Symbol('PROJECT_SOURCES');

export interface SyncResult {
  created: number;
  updated: number;
  // No source lists them any more, or they were taken down
  removed: number;
}

export interface ScrapedProjectRepository {
  // Stores the projects as the whole set of scraped projects: the ones already stored are
  // updated by code, and the ones missing from `projects` stop being listed
  sync(projects: ScrapedProject[]): Promise<SyncResult>;
}

export const SCRAPED_PROJECT_REPOSITORY = Symbol('SCRAPED_PROJECT_REPOSITORY');
