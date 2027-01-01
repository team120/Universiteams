// A text fragment of a PDF, with its position on the page
export interface PdfText {
  str: string;
  x: number;
  y: number;
}

export interface PdfTextReader {
  firstPage(data: ArrayBuffer): Promise<PdfText[]>;
}

export const PDF_TEXT_READER = Symbol('PDF_TEXT_READER');

export class PdfJsTextReader implements PdfTextReader {
  async firstPage(data: ArrayBuffer): Promise<PdfText[]> {
    // pdf.js is an ES module: loaded here so only a run of the ingestion loads it
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const pdf = await getDocument({ data: new Uint8Array(data), verbosity: 0 })
      .promise;
    try {
      const { items } = await (await pdf.getPage(1)).getTextContent();
      return items.flatMap((item) =>
        'str' in item
          ? [{ str: item.str, x: item.transform[4], y: item.transform[5] }]
          : [],
      );
    } finally {
      await pdf.destroy();
    }
  }
}
