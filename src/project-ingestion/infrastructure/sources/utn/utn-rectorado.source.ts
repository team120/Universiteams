import { Inject, Injectable } from '@nestjs/common';
import { ProjectSource } from '../../../application/ports';
import {
  htmlText,
  isoDate,
  normalizeCode,
  personName,
} from '../../../domain/normalizers';
import { SourceProject } from '../../../domain/scraped-project';
import { PAGE_FETCHER, PageFetcher } from '../../http/page-fetcher';
import { utn, utnFaculty, utnProgramme } from './utn';

export const utnRectoradoId = 'utn-rectorado';
export const utnRectoradoUrl =
  'https://utn.edu.ar/es/secretaria-sctyp/programas/proyectos-i-d/principal-vh';

const tableHeader = [
  'Codigo PID',
  'Regional',
  'Programa',
  'Denominación PID',
  'Fecha Inicio',
  'Fecha Fin',
  'Director',
];

// UTN Rectorado's page: one table, a project per row. The table is of the projects "in force"
// when it was published, so whether a project is still running comes from its end date
export const parseUtnRectoradoTable = (html: string): SourceProject[] => {
  const table = /<table[\s\S]*?<\/table>/.exec(html)?.[0] ?? '';
  const [header, ...rows] = [...table.matchAll(/<tr[\s\S]*?<\/tr>/g)].map(
    ([row]) =>
      [...row.matchAll(/<t[dh]\b[\s\S]*?<\/t[dh]>/g)].map(([cell]) =>
        htmlText(cell),
      ),
  );
  if (header?.join() !== tableHeader.join()) {
    throw new Error(`UTN's table changed its columns: ${header?.join()}`);
  }
  return rows.map(
    ([code, faculty, programme, title, start, end, director]) => ({
      sourceId: utnRectoradoId,
      url: utnRectoradoUrl,
      institution: utn,
      code: normalizeCode(code),
      title,
      director: personName(director),
      facility: utnFaculty(faculty),
      department: utnProgramme(programme),
      startDate: isoDate(start),
      endDate: isoDate(end),
    }),
  );
};

@Injectable()
export class UtnRectoradoSource implements ProjectSource {
  readonly id = utnRectoradoId;
  readonly name = 'UTN Rectorado';
  readonly url = utnRectoradoUrl;

  constructor(@Inject(PAGE_FETCHER) private readonly fetcher: PageFetcher) {}

  async fetchProjects() {
    return parseUtnRectoradoTable(await this.fetcher.text(this.url));
  }
}
