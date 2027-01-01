import { properWords } from './proper-words';

// The same project is MATCSN0008652 in one source and matcsn8652 in the other
export const normalizeCode = (code: string) =>
  code
    .toUpperCase()
    .replace(/\s/g, '')
    .replace(/^([A-Z]+)0+(?=\d)/, '$1');

// 1/4/2023 -> 2023-04-01
export const isoDate = (date: string) => {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(date.trim());
  if (!match) throw new Error(`Unexpected date: "${date}"`);
  return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
};

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const notInWord = { before: '(?<![\\p{L}\\d])', after: '(?![\\p{L}\\d])' };
// Longest first, so "Gran La Plata" wins over "La Plata"
const properWordsPattern = new RegExp(
  `${notInWord.before}(${[...properWords]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|')})${notInWord.after}`,
  'giu',
);
const properWordOf = new Map(
  properWords.map((word) => [word.toLowerCase(), word]),
);

const capitalsRatio = (title: string) =>
  (title.match(/\p{Lu}/gu)?.length ?? 0) /
  (title.match(/\p{L}/gu)?.length || 1);

// Most titles are published in all caps, some with a few lowercase words, and some without the
// capitals of acronyms. Titles in mixed case stay as they are
export const sentenceCase = (published: string) => {
  const title = published.replace(/^"([^"]*)"\.?$/, '$1');
  const cased =
    capitalsRatio(title) > 0.5 ||
    title.slice(1) === title.slice(1).toLowerCase()
      ? title
          .toLowerCase()
          .replace(/[\p{L}\d.-]*\d[\p{L}\d]*/gu, (word) => word.toUpperCase())
          .replace(
            properWordsPattern,
            (word) => properWordOf.get(word.toLowerCase()) ?? word,
          )
      : title;
  return cased
    .replace(
      /(^[^\p{L}\d]*|\.\s+)(\p{Ll})/gu,
      (_, before, letter) => before + letter.toUpperCase(),
    )
    .replace(/(?<=[^\s.]{2})\.$/, '');
};

const particles = new Set(['de', 'del', 'la', 'las', 'los', 'y']);

// INÉS, MARIANO NICOLÁS -> Mariano Nicolás Inés
export const personName = (name: string) => {
  const [surname, given = ''] = name.split(',');
  return `${given} ${surname}`
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((word) =>
      particles.has(word)
        ? word
        : word.replace(
            /(^|['’-])(\p{L})/gu,
            (_, before, letter) => before + letter.toUpperCase(),
          ),
    )
    .join(' ');
};

const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  nbsp: ' ',
};

const withoutTags = (html: string) =>
  html
    .split('<')
    .map((part, index) =>
      index === 0 ? part : part.slice(part.indexOf('>') + 1),
    )
    .join('');

// The text of an HTML fragment, on one line
export const htmlText = (html: string) =>
  withoutTags(html)
    .replace(/&#(x?)([\da-f]+);/gi, (_, hex, code) =>
      String.fromCodePoint(parseInt(code, hex ? 16 : 10)),
    )
    .replace(/&(\w+);/g, (entity, name) => entities[name] ?? entity)
    .replace(/\s+/g, ' ')
    .trim();

// A scraped project's end date decides whether it is still running. The sources are read rarely
// (UTN Rectorado's table is 14 months old), so a stored status would go stale
export const isFinished = (endDate: string, today: string) => endDate < today;
