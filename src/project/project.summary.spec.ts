import { projectSummary, summaryMaxLength } from './project.summary';

describe('projectSummary', () => {
  describe('plain text', () => {
    it.each([
      ['<p>Un proyecto</p>', 'Un proyecto'],
      ['<p>Uno</p><p>Dos</p>', 'Uno Dos'],
      ['Uno<br>Dos<br/>Tres', 'Uno Dos Tres'],
      ['<ul><li>Uno</li><li>Dos</li></ul>', 'Uno Dos'],
      ['<h2>Título</h2>Texto', 'Título Texto'],
      ['<p>Usa <strong>Arduino</strong>, y más</p>', 'Usa Arduino, y más'],
      ['<p>Mi<em>cro</em>bit</p>', 'Microbit'],
      ['<p><a href="https://example.com">Web</a></p>', 'Web'],
      [
        '<p>Usa <a href="https://example.com" title="A > B">Arduino</a>.</p>',
        'Usa Arduino.',
      ],
      ['<p data-x=\'1 > 0\'>Uno</p><div title="a>b">Dos</div>', 'Uno Dos'],
      ['<style media="a > b">p {}</style>Texto', 'Texto'],
      ['\n  <p>Uno\n\t dos</p>\n  ', 'Uno dos'],
      ['Datos &amp; redes', 'Datos & redes'],
      ['Uno&nbsp;dos', 'Uno dos'],
      ['Uno&nbsp;&nbsp; dos', 'Uno dos'],
      ['&lt;p&gt; no es una etiqueta', '<p> no es una etiqueta'],
      ['&quot;IoT&quot; &#39;y&#x27; &apos;más&apos;', "\"IoT\" 'y' 'más'"],
      ['Caf&#233; &#xE9;', 'Café é'],
      ['&amp;lt; se decodifica una vez', '&lt; se decodifica una vez'],
      ['&copy; desconocida queda igual', '&copy; desconocida queda igual'],
      ['&constructor; queda igual', '&constructor; queda igual'],
      ['<p>Texto</p><!-- comentario -->', 'Texto'],
      ['<style>p { color: red; }</style><p>Texto</p>', 'Texto'],
      ['<script>alert(1)</script>Texto', 'Texto'],
    ])('should turn %p into %p', (description, summary) => {
      expect(projectSummary(description)).toBe(summary);
    });
  });

  describe('length', () => {
    const words = (count: number) =>
      Array.from({ length: count }, (_, i) => `p${i % 10}`).join(' ');

    // 53 words of 2 characters and 52 spaces take 158 characters
    const prefix = words(53);

    it('should return a text of exactly the max length whole', () => {
      const text = `${prefix} x`;
      expect(text).toHaveLength(summaryMaxLength);

      expect(projectSummary(`<p>${text}</p>`)).toBe(text);
    });

    it('should keep a word that ends exactly at the max length', () => {
      expect(projectSummary(`${prefix} x más`)).toBe(`${prefix} x…`);
    });

    it('should drop a word that crosses the max length', () => {
      expect(projectSummary(`${prefix} xy más`)).toBe(`${prefix}…`);
    });

    it('should cut a longer text at the last word boundary and add an ellipsis', () => {
      // 52 words take 155 characters; "palabra" would end at 163
      expect(projectSummary(`${words(52)} palabra larga`)).toBe(
        `${words(52)}…`,
      );
    });

    it('should cut a single word longer than the max length at the max length', () => {
      const word = 'a'.repeat(summaryMaxLength + 10);

      expect(projectSummary(word)).toBe(`${'a'.repeat(summaryMaxLength)}…`);
    });

    it('should not split a character outside the BMP on a hard cut', () => {
      // The emoji takes two UTF-16 code units, at 159 and 160
      const word = `${'a'.repeat(summaryMaxLength - 1)}😀${'a'.repeat(10)}`;

      expect(projectSummary(word)).toBe(`${'a'.repeat(summaryMaxLength - 1)}…`);
    });

    it('should count the decoded text, not the markup', () => {
      const html = `<p><strong>${prefix.replace(/ /g, '&nbsp;')}</strong></p>`;

      expect(projectSummary(html)).toBe(prefix);
    });
  });

  describe('no text', () => {
    it.each([
      [undefined],
      [null],
      [''],
      ['   '],
      ['<p></p>'],
      ['<p> </p><p><br></p>'],
      ['<p>&nbsp;</p>'],
    ])('should return null for %p', (description) => {
      expect(projectSummary(description)).toBeNull();
    });
  });
});
