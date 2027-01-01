import {
  htmlText,
  isFinished,
  isoDate,
  normalizeCode,
  personName,
  sentenceCase,
} from './normalizers';

describe('normalizeCode', () => {
  it.each([
    ['MATCSN0008652', 'MATCSN8652'],
    ['matcsn8652', 'MATCSN8652'],
    ['patcsn 10136', 'PATCSN10136'],
    ['CCECSN0010095TC', 'CCECSN10095TC'],
    ['SNMATCI48', 'SNMATCI48'],
    ['MEMATC260', 'MEMATC260'],
  ])('should turn %s into %s', (code, expected) => {
    expect(normalizeCode(code)).toBe(expected);
  });
});

describe('sentenceCase', () => {
  it.each([
    [
      'TRATAMIENTOS DE ACERO AISI 316L EN LA PROVINCIA DE SANTA FE. FASE II.',
      'Tratamientos de acero AISI 316L en la provincia de Santa Fe. Fase II',
    ],
    ['(impresión de pta)', '(Impresión de PTA)'],
    ['"DERIVADOR DE ENERGÍA"', 'Derivador de energía'],
    ['LA INGENIERÍA DE LA U.T.N. F.R.C.', 'La ingeniería de la U.T.N. F.R.C.'],
    [
      'DESARROLLO Y FABRICACIÓN DE GALLETAS SIN TACC, Ley Nº27.642',
      'Desarrollo y fabricación de galletas sin TACC, ley Nº27.642',
    ],
    // "ia" and "ros" only as whole words
    ['BIOLOGÍA Y CARROS CON IA', 'Biología y carros con IA'],
    ['Sistemas de Visión con Python', 'Sistemas de Visión con Python'],
  ])('should turn %s into %s', (title, expected) => {
    expect(sentenceCase(title)).toBe(expected);
  });
});

describe('personName', () => {
  it.each([
    ['INÉS, MARIANO NICOLÁS', 'Mariano Nicolás Inés'],
    ["D'ANDREA, ADRIAN FABIO", "Adrian Fabio D'Andrea"],
    ['GARCÍA, MARÍA DEL CARMEN', 'María del Carmen García'],
    ['SARAVIA, CÉSAR M.', 'César M. Saravia'],
    ['Gisela PELOZO', 'Gisela Pelozo'],
  ])('should turn %s into %s', (name, expected) => {
    expect(personName(name)).toBe(expected);
  });
});

describe('isoDate', () => {
  it('should turn a day/month/year date into an ISO date', () => {
    expect(isoDate('1/4/2023')).toBe('2023-04-01');
    expect(isoDate(' 31/12/2026 ')).toBe('2026-12-31');
  });

  it('should fail on another format', () => {
    expect(() => isoDate('2023')).toThrow('Unexpected date');
  });
});

describe('htmlText', () => {
  it('should drop the tags and decode the entities', () => {
    expect(
      htmlText('<td> <strong>01</strong>&#8211; Cenizas &amp;\n biomasa</td>'),
    ).toBe('01– Cenizas & biomasa');
  });
});

describe('isFinished', () => {
  it('should be finished only after its end date', () => {
    expect(isFinished('2026-03-31', '2026-03-31')).toBe(false);
    expect(isFinished('2026-03-31', '2026-04-01')).toBe(true);
  });
});
