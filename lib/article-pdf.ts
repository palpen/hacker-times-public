import {boundedBytes} from './security';

export const MAX_ARTICLE_PDF_BYTES = 6_000_000;
const MAX_PDF_PAGES = 12;
const PDF_HEADER = [37, 80, 68, 70, 45]; // %PDF-

/** Fetch the file, not the GitHub UI. Keep the story's original link intact. */
export function githubPdfSource(url: string): string {
  const parsed = new URL(url);
  if (parsed.origin !== 'https://github.com' || parsed.username || parsed.password) return url;
  const match = /^\/([\w.-]+)\/([\w.-]+)\/blob\/(.+\.pdf)$/i.exec(parsed.pathname);
  if (!match || /%2f|%5c/i.test(parsed.pathname)) return url;
  return `https://raw.githubusercontent.com/${match[1]}/${match[2]}/${match[3]}`;
}

/** Extract text only. Never load URLs, fonts, links, attachments, or scripts from the PDF. */
export async function extractArticlePdf(response: Response, fullText = false) {
  const data = await boundedBytes(response, MAX_ARTICLE_PDF_BYTES, 10_000);
  if (data.length < 8 || !PDF_HEADER.every((byte, i) => data[i] === byte)) {
    return {status: 'invalid_pdf', excerpt: ''};
  }
  let release: (() => Promise<void>) | undefined;
  try {
    const {getDocument} = await import('unpdf/pdfjs');
    const loading = getDocument({data, disableFontFace: true, useSystemFonts: true,
      useWorkerFetch: false, useWasm: false, stopAtErrors: true, enableXfa: false, verbosity: 0});
    release = () => loading.destroy();
    const doc = await loading.promise;
    const limit = fullText ? 24_000 : 8_500;
    let excerpt = '';
    for (let page = 1; page <= Math.min(doc.numPages, MAX_PDF_PAGES) && excerpt.length < limit; page++) {
      const current = await doc.getPage(page);
      const content = await current.getTextContent();
      for (const item of content.items) {
        if (excerpt.length >= limit) break;
        if (!('str' in item)) continue;
        excerpt += item.str.slice(0, limit - excerpt.length);
        if (item.hasEOL) excerpt += ' ';
      }
      current.cleanup();
      excerpt += ' ';
    }
    excerpt = excerpt.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069\s]+/g, ' ').trim().slice(0, limit);
    const substantive = excerpt.length >= 120 && ((excerpt.match(/[\p{L}\p{N}]+/gu)?.length ?? 0) >= 20 || /[\u3040-\u30ff\u3400-\u9fff]{30}/u.test(excerpt));
    return substantive ? {status: 'fetched', excerpt} : {status: 'pdf_no_extractable_text', excerpt: ''};
  } catch {
    return {status: 'pdf_extraction_failed', excerpt: ''};
  } finally {
    await release?.().catch(() => {});
  }
}
