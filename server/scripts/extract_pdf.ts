/** Extract a PDF to markdown, figures and pages.json. Run from server/: bun scripts/extract_pdf.ts [pdf] [--start 1] [--pages 50] [--out dir]. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { logger } from '../src/config/logger.js';
import { extractPdf } from '../src/service/pdf_extract.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const argv = process.argv.slice(2);
const flag = (name: string, fallback: string) => {
  const index = argv.indexOf(`--${name}`);
  return index === -1 ? fallback : argv[index + 1];
};
const pdfPath = argv.find((arg, i) => !arg.startsWith('--') && !argv[i - 1]?.startsWith('--')) ?? resolve(root, 'assets/Gale Encyclopedia of Medicine_Vol.1-5_2ndEdition_Merged.pdf');
const outDir = resolve(flag('out', resolve(root, 'assets/extracted')));

mkdirSync(outDir, { recursive: true });
const result = await extractPdf(readFileSync(pdfPath), {
  start: Math.max(Number(flag('start', '1')), 1) - 1,
  count: Number(flag('pages', '50')),
  imagesDir: `${outDir}/images`,
});
writeFileSync(`${outDir}/content.md`, result.markdown);
writeFileSync(`${outDir}/pages.json`, JSON.stringify({ source: basename(pdfPath), pageOffset: 0, sections: result.sections }));
logger.info({ pdf: basename(pdfPath), pages: result.pages, images: result.images, sections: result.sections.length, out: outDir }, 'extract done');
