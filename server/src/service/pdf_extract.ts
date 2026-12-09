/** Extract markdown, figures and page-aware section metadata from a PDF with MuPDF (the engine behind PyMuPDF). */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

import * as mupdf from 'mupdf';

import { logger } from '../config/logger.js';

type Line = { bbox: { y: number }; font: { weight: string; size: number }; text: string };
type Rect = [number, number, number, number];
type Block = { type: 'text' | 'image'; bbox: { x: number; y: number; w: number; h: number }; lines?: Line[] };

const HEADER_BAND = 0.08;
const FOOTER_BAND = 0.92;
const MIN_IMAGE_AREA = 0.01;
const MIN_IMAGE_SIDE = 60;
const RECURRING_PAGE_SHARE = 0.5;
const MIN_RECURRING_PAGES = 5;
const CLUSTER_GAP = 6;
const LABEL_GAP = 45;
const LABEL_MAX_CHARS = 40;
const MAX_FRAME_AREA = 0.6;
const IMAGE_SCALE = 2;


export interface PdfSection { topic: string; heading: string; pageStart: number; pageEnd: number }
export interface PdfExtraction { markdown: string; sections: PdfSection[]; pageCount: number; pages: number; images: number }
export interface PdfExtractOptions {
  /** First page to read, 0-based. */
  start?: number;
  /** Number of pages to read; default is all. */
  count?: number;
  /** Directory for extracted figures; omitted means figures are linked but not saved. */
  imagesDir?: string;
  onProgress?: (done: number, total: number) => void;
}

const yieldToEventLoop = () => new Promise<void>(resolve => setImmediate(resolve));

/** Pages are read one at a time with a yield in between, so a long book does not freeze the server. */
export async function extractPdf(buffer: Uint8Array, options: PdfExtractOptions = {}): Promise<PdfExtraction> {
  const imagesDir = options.imagesDir;
  const doc = mupdf.Document.openDocument(buffer, 'application/pdf');
  const pageCount = doc.countPages();
  const first = Math.max(options.start ?? 0, 0);
  const pages = Array.from({ length: Math.max(0, Math.min(options.count ?? pageCount, pageCount - first)) }, (_, i) => first + i);

  function pageData(number: number) {
    const textPage = doc.loadPage(number);
    const stext = textPage.toStructuredText('preserve-images');
    const images: mupdf.Image[] = [];
    const vectors: Rect[] = [];
    stext.walk({
      onImageBlock: (_bbox, _transform, image) => void images.push(image),
      onVector: bbox => void vectors.push(bbox),
    });
    const blocks = (JSON.parse(stext.asJSON()) as { blocks: Block[] }).blocks;
    const release = () => {
      for (const image of images) image.destroy();
      stext.destroy();
      textPage.destroy();
    };
    return { blocks, images, vectors, release };
  }

  const STATS_SAMPLE = 200;
  const sample = pages.filter((_, i) => i % Math.max(1, Math.floor(pages.length / STATS_SAMPLE)) === 0);
  const data = new Map(sample.map(number => [number, pageData(number)]));

  const signatureCounts = new Map<string, number>();
  for (const { images } of data.values()) {
    for (const signature of new Set(images.map(image => `${image.getWidth()}x${image.getHeight()}`))) {
      signatureCounts.set(signature, (signatureCounts.get(signature) ?? 0) + 1);
    }
  }
  const recurring = new Set([...signatureCounts].filter(([, n]) => n >= MIN_RECURRING_PAGES && n / sample.length > RECURRING_PAGE_SHARE).map(([signature]) => signature));

  const sizeWeights = new Map<number, number>();
  for (const { blocks } of data.values()) {
    for (const block of blocks) {
      for (const line of block.lines ?? []) {
        const size = Math.round(line.font.size);
        sizeWeights.set(size, (sizeWeights.get(size) ?? 0) + line.text.length);
      }
    }
  }
  const bodySize = [...sizeWeights].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
  for (const { release } of data.values()) release();
  data.clear();

  function joinLines(lines: Line[]): string {
    return lines.reduce((text, line) => {
      const next = line.text.trim();
      if (!text) return next;
      return /\w-$/.test(text) && /^[a-z]/.test(next) ? text.slice(0, -1) + next : `${text} ${next}`;
    }, '');
  }

  function headingLevel(block: Block, text: string): number {
    const [line] = block.lines ?? [];
    if (!line || block.lines!.length !== 1 || text.length > 80 || /[.,;:]$/.test(text)) return 0;
    const ratio = line.font.size / bodySize;
    if (ratio >= 1.6) return 1;
    if (ratio >= 1.25) return 2;
    return line.font.weight === 'bold' && ratio >= 0.9 ? 3 : 0;
  }

  if (imagesDir) {
    rmSync(imagesDir, { recursive: true, force: true });
    mkdirSync(imagesDir, { recursive: true });
  }
  let imageTotal = 0;

  const area = (r: Rect) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);
  const union = (a: Rect, b: Rect): Rect => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
  const touches = (a: Rect, b: Rect, gap: number) => a[0] - gap <= b[2] && b[0] - gap <= a[2] && a[1] - gap <= b[3] && b[1] - gap <= a[3];
  const contains = (outer: Rect, inner: Rect, slack = 1) => outer[0] - slack <= inner[0] && outer[1] - slack <= inner[1] && outer[2] + slack >= inner[2] && outer[3] + slack >= inner[3];
  const toRect = (b: Block['bbox']): Rect => [b.x, b.y, b.x + b.w, b.y + b.h];

  function figureRegions(blocks: Block[], images: mupdf.Image[], vectors: Rect[], page: Rect): Rect[] {
    const tiles = blocks.filter(block => block.type === 'image').map((block, i) => ({ rect: toRect(block.bbox), image: images[i] })).filter(tile => tile.image);
    const clusters: { rect: Rect; signatures: string[] }[] = [];
    for (const tile of tiles) {
      const signature = `${tile.image.getWidth()}x${tile.image.getHeight()}`;
      let merged = { rect: tile.rect, signatures: [signature] };
      for (let i = clusters.length - 1; i >= 0; i--) {
        if (!touches(clusters[i].rect, merged.rect, CLUSTER_GAP)) continue;
        merged = { rect: union(clusters[i].rect, merged.rect), signatures: [...clusters[i].signatures, ...merged.signatures] };
        clusters.splice(i, 1);
      }
      clusters.push(merged);
    }

    const pageHeight = page[3] - page[1];
    const labelRects = blocks
      .filter(block => block.type === 'text' && block.bbox.h < block.bbox.w * 2 && (block.lines?.length ?? 0) <= 2 && joinLines(block.lines ?? []).length < LABEL_MAX_CHARS)
      .map(block => toRect(block.bbox));
    return clusters
      .filter(({ rect, signatures }) => {
        if (signatures.every(signature => recurring.has(signature))) return false;
        if (area(rect) / area(page) < MIN_IMAGE_AREA || rect[2] - rect[0] < MIN_IMAGE_SIDE || rect[3] - rect[1] < MIN_IMAGE_SIDE) return false;
        const height = rect[3] - rect[1];
        const overlap = Math.max(0, Math.min(rect[3], pageHeight * HEADER_BAND) - rect[1]) + Math.max(0, rect[3] - Math.max(rect[1], pageHeight * FOOTER_BAND));
        return overlap / height <= 0.5;
      })
      .map(({ rect }) => {
        const frame = vectors.filter(v => contains(v, rect, 2) && area(v) < area(page) * MAX_FRAME_AREA).sort((a, b) => area(a) - area(b))[0];
        if (frame) return frame;
        let region: Rect = [rect[0] - 4, rect[1] - 4, rect[2] + 4, rect[3] + 4];
        for (let grown = true; grown; ) {
          grown = false;
          for (const label of labelRects) {
            if (contains(region, label) || !touches(region, label, LABEL_GAP)) continue;
            region = union(region, label);
            grown = true;
          }
        }
        return [region[0] - 8, region[1] - 8, region[2] + 8, region[3] + 8] as Rect;
      });
  }

  function renderRegion(page: mupdf.Page, region: Rect): Uint8Array {
    const scale = IMAGE_SCALE;
    const bounds: Rect = [Math.floor(region[0] * scale), Math.floor(region[1] * scale), Math.ceil(region[2] * scale), Math.ceil(region[3] * scale)];
    const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, bounds, false);
    pixmap.clear(255);
    const device = new mupdf.DrawDevice(mupdf.Matrix.scale(scale, scale), pixmap);
    page.run(device, mupdf.Matrix.identity);
    device.close();
    const png = pixmap.asPNG();
    device.destroy();
    pixmap.destroy();
    return png;
  }

  const FURNITURE = /gale encyclopedia of medicine/i;
  const RESOURCES = /^#{1,2} Resources$/i;
  const DEFINITION = /^#{1,2} Definition$/i;
  const KEY_TERMS = /^## KEY TERMS$/i;
  const isHeading = (text: string) => /^#{1,2} /.test(text);

  type Part = { text: string; page: number };

  function isFurniture(block: Block, text: string, pageHeight: number): boolean {
    if (text.length >= 80) return false;
    const { y, h, w } = block.bbox;
    return h > w * 2 || FURNITURE.test(text) || y + h < pageHeight * HEADER_BAND || y > pageHeight * FOOTER_BAND;
  }

  function dropResources(parts: Part[]): Part[] {
    const dropped = new Set<number>();
    for (let i = 0; i < parts.length; i++) {
      if (!RESOURCES.test(parts[i].text)) continue;
      const definition = parts.findIndex((part, j) => j > i && DEFINITION.test(part.text));
      const end = definition === -1 ? parts.length : definition;
      const title = definition === -1 ? -1 : parts.map((part, j) => (j > i && j < end && isHeading(part.text) ? j : -1)).filter(j => j !== -1).pop() ?? -1;
      for (let j = i; j < end; j++) {
        if (j !== title && !parts[j].text.startsWith('![')) dropped.add(j);
      }
    }
    return parts.filter((_, index) => !dropped.has(index));
  }

  function mergeKeyTerms(parts: Part[]): Part[] {
    const out: Part[] = [];
    let terms: Part[] = [];
    const flush = () => {
      if (terms.length) out.push({ text: '## Key Terms', page: terms[0].page }, ...terms);
      terms = [];
    };
    for (let i = 0; i < parts.length; i++) {
      if (/^# /.test(parts[i].text)) flush();
      if (!KEY_TERMS.test(parts[i].text)) {
        out.push(parts[i]);
        continue;
      }
      for (i++; i < parts.length && !isHeading(parts[i].text); i++) terms.push(parts[i]);
      i--;
    }
    flush();
    return out;
  }

  const parts: Part[] = [];
  const push = (text: string, page: number) => void parts.push({ text, page });

  for (const number of pages) {
    const loaded = data.get(number);
    const { blocks, images, vectors, release } = loaded ?? pageData(number);
    const page = doc.loadPage(number);
    const bounds = page.getBounds() as Rect;
    const [, , , pageHeight] = bounds;
    const regions = figureRegions(blocks, images, vectors, bounds);
    const labels = regions.map(() => [] as string[]);
    const slots = new Map<number, number>();

    for (const block of blocks) {
      const rect = toRect(block.bbox);
      const inside = regions.findIndex(region => contains(region, rect, 2));
      if (inside !== -1 && !slots.has(inside)) {
        slots.set(inside, parts.length);
        push('', number + 1);
      }
      if (block.type === 'image') continue;
      const text = joinLines(block.lines ?? []).replace(/\s+/g, ' ').trim();
      if (!text) continue;
      if (inside !== -1) {
        if (!isFurniture(block, text, pageHeight) && !/[\uFFFD\[\]]/.test(text)) labels[inside].push(text);
        continue;
      }
      if (isFurniture(block, text, pageHeight)) continue;
      const level = headingLevel(block, text);
      if (level && text.length <= 2) continue;
      push(level ? `${'#'.repeat(level === 3 ? 2 : 1)} ${text}` : text.replace(/^[•●▪◦]\s*/, '- '), number + 1);
    }

    regions.forEach((region, index) => {
      const name = `page_${number + 1}_${index}.png`;
      if (imagesDir) writeFileSync(`${imagesDir}/${name}`, renderRegion(page, region));
      const markdown = `![${labels[index].join(', ') || 'figure'}](images/${name})`;
      const slot = slots.get(index);
      if (slot === undefined) push(markdown, number + 1);
      else parts[slot].text = markdown;
      imageTotal++;
    });

    page.destroy();
    if (!loaded) release();
    await yieldToEventLoop();
    if ((number + 1) % 100 === 0) {
      logger.info({ page: number + 1, parts: parts.length, images: imageTotal }, 'extract progress');
      options.onProgress?.(number + 1 - first, pages.length);
    }
  }

  const kept = mergeKeyTerms(dropResources(parts.filter(part => part.text !== '')));
  const markdown = `${kept.map(part => part.text).join('\n\n')}\n`;
  type Section = { topic: string; heading: string; pageStart: number; pageEnd: number };
  const sections: Section[] = [];
  let topic = '';
  for (const { text, page } of kept) {
    if (/^# /.test(text)) topic = text.slice(2);
    else if (/^## /.test(text)) sections.push({ topic, heading: text.slice(3), pageStart: page, pageEnd: page });
    else if (sections.length) sections.at(-1)!.pageEnd = Math.max(sections.at(-1)!.pageEnd, page);
  }
  logger.info({ pages: pages.length, images: imageTotal, sections: sections.length, bodySize }, 'pdf extracted');
  return { markdown, sections, pageCount, pages: pages.length, images: imageTotal };

}
