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
import {
  PDF_TEXT_READER,
  PdfText,
  PdfTextReader,
} from '../../pdf/pdf-text-reader';
import { utn, utnFaculty, utnProgrammeOfCode } from './utn';

export const utnFrsnId = 'utn-frsn';
export const utnFrsnUrl = 'https://www.frsn.utn.edu.ar/?page_id=198';

export interface FrsnListItem {
  title: string;
  pdfUrl: string;
}

export interface FrsnSheet {
  code: string;
  director: string;
  coDirector?: string;
  startDate: string;
  endDate: string;
}

// FRSN's page: each project is a numbered link to its PDF. The codes next to the links have
// typos, so the code comes from the PDF
export const parseFrsnList = (html: string): FrsnListItem[] =>
  [
    ...html.matchAll(/<a\b[^>]*href="([^"]+\.pdf)"[^>]*>([\s\S]*?)<\/a>/g),
  ].flatMap(([, pdfUrl, label]) => {
    const numbered = /^\d+\s*[–-]\s*(.+)$/.exec(htmlText(label));
    return numbered ? [{ pdfUrl, title: numbered[1] }] : [];
  });

// The sheet has two columns: director | co-director, start | end. Reads only those cells and the
// code. It must never read "INTEGRANTES FRSN" (the team, which includes students) or "RESUMEN
// TÉCNICO" (the abstract, published without a licence)
export const parseFrsnSheet = (items: PdfText[]): FrsnSheet => {
  const rows = new Map<number, PdfText[]>();
  for (const item of items) {
    const y =
      [...rows.keys()].find((key) => Math.abs(key - item.y) < 3) ?? item.y;
    rows.set(y, [...(rows.get(y) ?? []), item]);
  }
  const lines = [...rows.entries()]
    .sort(([a], [b]) => b - a)
    .map(([, row]) => row.sort((a, b) => a.x - b.x));
  const lineText = (line: PdfText[]) =>
    line
      .map(({ str }) => str)
      .join('')
      .replace(/\s+/g, ' ')
      .trim();

  const end = lines.findIndex((line) =>
    /INTEGRANTES|RESUMEN/.test(lineText(line)),
  );
  const sheet = lines.slice(0, end === -1 ? undefined : end);
  const find = (pattern: RegExp) =>
    sheet.findIndex((line) => pattern.test(lineText(line)));
  const labels = find(/^DIRECTOR.*CODIRECTOR/);
  const dates = find(/INICIO.*FINALIZACI[ÓO]N/);
  const code = /^CODIGO\s*:\s*(.+)$/.exec(
    lineText(sheet[find(/^CODIGO/)] ?? []),
  )?.[1];
  const split = sheet[labels]?.find(({ str }) => /CODIRECTOR/.test(str))?.x;
  const [start, finish] =
    lineText(sheet[dates] ?? [])
      .match(/\d{1,2}\/\d{1,2}\/\d{4}/g)
      ?.map(isoDate) ?? [];
  if (!code || !split || dates <= labels || !start || !finish) {
    throw new Error('The PDF is not laid out like the other project sheets');
  }

  const names = sheet.slice(labels + 1, dates);
  const column = (inColumn: (x: number) => boolean) =>
    names
      .map((line) => lineText(line.filter(({ x }) => inColumn(x))))
      .join(' ')
      .trim();
  const director = column((x) => x < split - 1);
  const coDirector = column((x) => x >= split - 1);
  if (!director) throw new Error(`${code} has no director`);
  return {
    code: normalizeCode(code),
    director: personName(director),
    ...(coDirector &&
      !/^no tiene$/i.test(coDirector) && {
        coDirector: personName(coDirector),
      }),
    startDate: start,
    endDate: finish,
  };
};

// UTN's San Nicolás faculty: newer than UTN Rectorado's table and maintained by the faculty
@Injectable()
export class UtnFrsnSource implements ProjectSource {
  readonly id = utnFrsnId;
  readonly name = 'UTN Facultad Regional San Nicolás';
  readonly url = utnFrsnUrl;

  constructor(
    @Inject(PAGE_FETCHER) private readonly fetcher: PageFetcher,
    @Inject(PDF_TEXT_READER) private readonly pdfReader: PdfTextReader,
  ) {}

  async fetchProjects(): Promise<SourceProject[]> {
    const list = parseFrsnList(await this.fetcher.text(this.url));
    const projects: SourceProject[] = [];
    // One PDF at a time: the fetcher pauses between them
    for (const { title, pdfUrl } of list) {
      // The page is not ours: it must not make the ingestion read anything but FRSN's own files
      if (!pdfUrl.startsWith(`${new URL(this.url).origin}/`)) {
        throw new Error(`${pdfUrl} is not a file of ${this.url}`);
      }
      const pdf = await this.fetcher.bytes(pdfUrl);
      let sheet: FrsnSheet;
      try {
        sheet = parseFrsnSheet(await this.pdfReader.firstPage(pdf));
      } catch (error) {
        throw new Error(`Could not parse ${pdfUrl}: ${error}`);
      }
      const department = utnProgrammeOfCode(sheet.code);
      projects.push({
        sourceId: this.id,
        url: pdfUrl,
        institution: utn,
        title,
        facility: utnFaculty('San Nicolás'),
        // Without it, the merge takes the programme from UTN Rectorado's table
        ...(department && { department }),
        ...sheet,
      });
    }
    return projects;
  }
}
