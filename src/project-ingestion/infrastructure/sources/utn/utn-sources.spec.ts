import { PageFetcher } from '../../http/page-fetcher';
import { PdfText, PdfTextReader } from '../../pdf/pdf-text-reader';
import {
  parseFrsnList,
  parseFrsnSheet,
  UtnFrsnSource,
} from './utn-frsn.source';
import {
  parseUtnRectoradoTable,
  UtnRectoradoSource,
  utnRectoradoUrl,
} from './utn-rectorado.source';

const row = (...cells: string[]) =>
  `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`;
const header = row(
  'Codigo PID',
  'Regional',
  'Programa',
  'Denominación PID',
  'Fecha Inicio',
  'Fecha Fin',
  'Director',
);
const table = (...rows: string[]) =>
  `<table><tbody>${header}${rows.join('')}</tbody></table>`;
const cenizas = row(
  'MATCSN0008652',
  'San Nicolás',
  'Materiales',
  'VALORIZACIÓN DE CENIZAS &amp; BIOMASA',
  '1/4/2023',
  '31/3/2026',
  'PELOZO, GISELA',
);

// A project sheet like FRSN's: two columns, and words cut in fragments
const sheet = ({
  coDirector = ['Guillermo C', 'AMPOMAR'],
  code = ['MATCSN', '8652'],
} = {}): PdfText[] => [
  { str: 'DENOMINACION:', x: 91, y: 760 },
  { str: 'CODIGO', x: 91, y: 733 },
  { str: ':', x: 128, y: 733 },
  { str: ' ', x: 131, y: 733 },
  ...code.map((str, index) => ({ str, x: 134 + index * 28, y: 733 })),
  { str: 'DIRECTOR', x: 91, y: 696 },
  { str: ':', x: 137, y: 696 },
  { str: 'CODIRECTOR', x: 303, y: 696 },
  { str: ':', x: 363, y: 696 },
  { str: 'Gi', x: 91, y: 682 },
  { str: 'sela', x: 100, y: 682 },
  { str: ' ', x: 118, y: 682 },
  { str: 'PELOZO', x: 120, y: 682 },
  ...coDirector.map((str, index) => ({ str, x: 303 + index * 53, y: 682 })),
  { str: 'INICIO: ', x: 91, y: 669 },
  { str: '01/04/2023', x: 126, y: 669 },
  { str: 'FINALIZACIÓN', x: 303, y: 669 },
  { str: ': ', x: 368, y: 669 },
  { str: '31/03/2027', x: 373, y: 669 },
  { str: 'INTEGRANTES FRSN:', x: 91, y: 655 },
  { str: 'Una Estudiante', x: 91, y: 642 },
  { str: 'RESUMEN TÉCNICO:', x: 91, y: 620 },
  { str: 'Los residuos derivados', x: 91, y: 606 },
];

const utn = {
  name: 'Universidad Tecnológica Nacional',
  abbreviation: 'UTN',
  web: 'https://utn.edu.ar',
};
const frsn = { name: 'Regional San Nicolás', abbreviation: 'FRSN' };

describe("UTN Rectorado's table", () => {
  it('should read each row', () => {
    expect(parseUtnRectoradoTable(table(cenizas))).toEqual([
      {
        sourceId: 'utn-rectorado',
        url: utnRectoradoUrl,
        institution: utn,
        code: 'MATCSN8652',
        title: 'VALORIZACIÓN DE CENIZAS & BIOMASA',
        director: 'Gisela Pelozo',
        facility: frsn,
        department: { name: 'Materiales', abbreviation: 'MA' },
        startDate: '2023-04-01',
        endDate: '2026-03-31',
      },
    ]);
  });

  it('should fail when the columns or the dates change, instead of storing wrong data', () => {
    expect(() =>
      parseUtnRectoradoTable(table(cenizas).replace('Programa', 'Director')),
    ).toThrow('changed its columns');
    expect(() => parseUtnRectoradoTable('<p>En mantenimiento</p>')).toThrow(
      'changed its columns',
    );
    expect(() =>
      parseUtnRectoradoTable(table(cenizas).replace('1/4/2023', '2023')),
    ).toThrow('Unexpected date');
  });

  it('should read the table from its page', async () => {
    const fetcher: PageFetcher = {
      text: jest.fn(async () => table(cenizas)),
      bytes: jest.fn(),
    };

    const projects = await new UtnRectoradoSource(fetcher).fetchProjects();

    expect(fetcher.text).toHaveBeenCalledWith(utnRectoradoUrl);
    expect(projects.map(({ code }) => code)).toEqual(['MATCSN8652']);
  });
});

describe("FRSN's list", () => {
  it('should read the numbered links to PDFs, and no other link', () => {
    const html = `
      <p><a href="https://www.frsn.utn.edu.ar/01.pdf" target="_blank"><strong>01</strong>&#8211; Valorización de cenizas</a></p>
      <p><a href="https://www.frsn.utn.edu.ar/12.pdf">12-Herramientas</a></p>
      <p><a href="https://www.frsn.utn.edu.ar/reglamento.pdf">Reglamento</a> <a href="/contacto">Contacto</a></p>`;
    expect(parseFrsnList(html)).toEqual([
      {
        pdfUrl: 'https://www.frsn.utn.edu.ar/01.pdf',
        title: 'Valorización de cenizas',
      },
      { pdfUrl: 'https://www.frsn.utn.edu.ar/12.pdf', title: 'Herramientas' },
    ]);
  });
});

describe("FRSN's project sheet", () => {
  it('should read the code, the directors and the dates, and nothing of the team or the abstract', () => {
    const parsed = parseFrsnSheet(sheet());

    expect(parsed).toEqual({
      code: 'MATCSN8652',
      director: 'Gisela Pelozo',
      coDirector: 'Guillermo Campomar',
      startDate: '2023-04-01',
      endDate: '2027-03-31',
    });
    expect(JSON.stringify(parsed)).not.toMatch(/Estudiante|residuos/i);
  });

  it('should have no co-director when the sheet says so', () => {
    expect(
      parseFrsnSheet(sheet({ coDirector: ['No tiene'] })),
    ).not.toHaveProperty('coDirector');
  });

  it('should fail on another layout', () => {
    expect(() =>
      parseFrsnSheet(sheet().filter(({ str }) => str !== 'CODIRECTOR')),
    ).toThrow('not laid out');
  });
});

describe('UtnFrsnSource', () => {
  const list = `
    <a href="https://www.frsn.utn.edu.ar/01.pdf">01- valorización de cenizas</a>
    <a href="https://www.frsn.utn.edu.ar/02.pdf">02- gestión</a>`;

  it('should read the list, then each PDF in order', async () => {
    const fetcher: PageFetcher = {
      text: jest.fn(async () => list),
      bytes: jest.fn(
        async (url: string) => new TextEncoder().encode(url).buffer,
      ),
    };
    const pdfReader: PdfTextReader = {
      firstPage: jest.fn(async (data: ArrayBuffer) =>
        new TextDecoder().decode(data).endsWith('01.pdf')
          ? sheet()
          : sheet({ code: ['SNTOEC977'] }),
      ),
    };

    const projects = await new UtnFrsnSource(
      fetcher,
      pdfReader,
    ).fetchProjects();

    expect(fetcher.bytes).toHaveBeenNthCalledWith(
      1,
      'https://www.frsn.utn.edu.ar/01.pdf',
    );
    expect(fetcher.bytes).toHaveBeenNthCalledWith(
      2,
      'https://www.frsn.utn.edu.ar/02.pdf',
    );
    expect(projects).toEqual([
      {
        sourceId: 'utn-frsn',
        url: 'https://www.frsn.utn.edu.ar/01.pdf',
        institution: utn,
        code: 'MATCSN8652',
        title: 'valorización de cenizas',
        director: 'Gisela Pelozo',
        coDirector: 'Guillermo Campomar',
        facility: frsn,
        startDate: '2023-04-01',
        endDate: '2027-03-31',
      },
      expect.objectContaining({
        code: 'SNTOEC977',
        // Only the new codes tell the programme
        department: {
          name: 'Tecnología de las Organizaciones',
          abbreviation: 'TO',
        },
      }),
    ]);
  });

  it('should tell which PDF could not be parsed', async () => {
    const fetcher: PageFetcher = {
      text: async () => list,
      bytes: async () => new ArrayBuffer(0),
    };
    const pdfReader: PdfTextReader = { firstPage: async () => [] };

    await expect(
      new UtnFrsnSource(fetcher, pdfReader).fetchProjects(),
    ).rejects.toThrow('Could not parse https://www.frsn.utn.edu.ar/01.pdf');
  });

  it.each([
    'http://169.254.169.254/latest/01.pdf',
    'https://www.frsn.utn.edu.ar.example.com/01.pdf',
    'http://www.frsn.utn.edu.ar/01.pdf',
  ])('should not read %s, which is not a file of FRSN', async (pdfUrl) => {
    const fetcher: PageFetcher = {
      text: async () => `<a href="${pdfUrl}">01- valorización</a>`,
      bytes: jest.fn(async () => new ArrayBuffer(0)),
    };
    const pdfReader: PdfTextReader = { firstPage: async () => sheet() };

    await expect(
      new UtnFrsnSource(fetcher, pdfReader).fetchProjects(),
    ).rejects.toThrow('is not a file of');
    expect(fetcher.bytes).not.toHaveBeenCalled();
  });
});
