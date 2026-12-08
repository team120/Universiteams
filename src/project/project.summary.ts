export const summaryMaxLength = 160;

// Tags that end a block of text: they become a space so words don't merge
const blockTags =
  'address|article|aside|blockquote|br|dd|div|dl|dt|figcaption|figure|footer|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|tbody|td|tfoot|th|thead|tr|ul';
// The inside of a tag, where a quoted attribute value may hold a ">"
const tagContent = `(?:[^>"']|"[^"]*"|'[^']*')*`;
const blockTagPattern = new RegExp(
  `<\\/?(?:${blockTags})(?:\\s${tagContent})?\\/?>`,
  'gi',
);
const nonTextElementPattern = new RegExp(
  `<(script|style)\\b${tagContent}>[\\s\\S]*?<\\/\\1\\s*>`,
  'gi',
);
const commentPattern = /<!--[\s\S]*?-->/g;
const tagPattern = new RegExp(`<${tagContent}>`, 'g');
const entityPattern = /&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi;
const namedEntities = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
]);

const decodeCodePoint = (codePoint: number, entity: string) =>
  codePoint > 0 && codePoint <= 0x10ffff
    ? String.fromCodePoint(codePoint)
    : entity;

// Decodes in one pass, so "&amp;lt;" becomes "&lt;" and not "<"
const decodeEntities = (text: string) =>
  text.replace(
    entityPattern,
    (entity, decimal?: string, hex?: string, name?: string) => {
      if (decimal) return decodeCodePoint(parseInt(decimal, 10), entity);
      if (hex) return decodeCodePoint(parseInt(hex, 16), entity);
      return namedEntities.get(name.toLowerCase()) ?? entity;
    },
  );

const truncate = (text: string) => {
  if (text.length <= summaryMaxLength) return text;

  const cut = text.slice(0, summaryMaxLength);
  // The word at the limit is whole when a space follows it
  if (text[summaryMaxLength] === ' ') return `${cut}…`;

  const lastSpace = cut.lastIndexOf(' ');
  if (lastSpace > 0) return `${cut.slice(0, lastSpace)}…`;

  // A hard cut must not split a character outside the BMP in half
  const lastCode = cut.charCodeAt(cut.length - 1);
  const isHighSurrogate = lastCode >= 0xd800 && lastCode <= 0xdbff;
  return `${isHighSurrogate ? cut.slice(0, -1) : cut}…`;
};

/**
 * Plain-text summary of a rich text (HTML) project description: no tags,
 * entities decoded, whitespace collapsed, cut at a word boundary.
 * Null when the description has no text.
 */
export const projectSummary = (description?: string | null): string | null => {
  if (!description) return null;

  const text = decodeEntities(
    description
      .replace(nonTextElementPattern, ' ')
      .replace(commentPattern, '')
      .replace(blockTagPattern, ' ')
      .replace(tagPattern, ''),
  )
    .replace(/\s+/g, ' ')
    .trim();

  return text ? truncate(text) : null;
};
