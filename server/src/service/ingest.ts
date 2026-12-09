/** Validate uploads, generate embeddings, and persist chunks in Qdrant. */
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { RequestHandler } from 'express';
import multer from 'multer';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { type KnowledgeBaseChunk } from '../models/chunk.js';
import { extractPdf, type PdfExtraction, type PdfSection } from './pdf_extract.js';
import { DEFAULT_CHUNK_OPTIONS, processKnowledgeBase, splitOversizedChunk } from './chunker.js';
import { deleteStaleTopicChunks, ensureCollection, existingIds, searchableText, upsertChunks } from './clients/qdrant_client.js';
import { countTokens, embedBatch } from './clients/embedding_client.js';
import { getRedisClient } from './clients/redis_client.js';
import { bumpCorpusGeneration } from './answer_cache.js';
import { invalidateTopicCache, topicsRedisKey } from './topic_match.js';

const allowedExtensions = new Set(['.txt', '.md', '.pdf']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 200 * 1024 * 1024 },
});

export type ChunkEnricher = (chunk: KnowledgeBaseChunk) => Record<string, unknown>;

/** Extract topic and subheading metadata from one chunk. */
export function getChunkMetadata(chunk: KnowledgeBaseChunk, enrich: ChunkEnricher) {
  const subheadings = chunk.sections.map(section =>
    section.replace(/\s+\(\d+\/\d+\)$/, '').toLowerCase(),
  );
  const parts = chunk.sections
    .map(section => section.match(/\((\d+)\/\d+\)$/)?.[1])
    .filter((part): part is string => part !== undefined)
    .map(Number);

  return {
    ...chunk.metadata,
    ...enrich(chunk),
    text: chunk.content,
    topic: chunk.topicTitle,
    subheadings,
    parts: parts[0] ?? 0,
  };
}

/** Build a deduplicated topic-to-subheading map from processed chunks. */
function collectTopics(chunks: KnowledgeBaseChunk[]): Record<string, string[]> {
  const topics = new Map<string, Set<string>>();

  for (const chunk of chunks) {
    const subheadings = topics.get(chunk.topicTitle) ?? new Set<string>();

    for (const section of chunk.sections) {
      subheadings.add(section.replace(/\s+\(\d+\/\d+\)$/, '').toLowerCase());
    }

    topics.set(chunk.topicTitle, subheadings);
  }

  return Object.fromEntries(
    [...topics].map(([topic, subheadings]) => [topic, [...subheadings]]),
  );
}

/** Persist all topics and subheadings in Redis. */
export async function storeTopics(chunks: KnowledgeBaseChunk[]): Promise<void> {
  const topics = collectTopics(chunks);
  const redis = await getRedisClient();
  await redis.set(topicsRedisKey, JSON.stringify(topics));
  invalidateTopicCache();
}

/** Parse multipart payload flag, preserving Pinecone ingestion by default. */
function parsePayload(value: unknown): boolean | undefined {
  if (value === undefined || value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  return undefined;
}

/** Stable UUID from chunk content, so re-ingesting the same text overwrites instead of duplicating. */
export function chunkId(chunk: KnowledgeBaseChunk): string {
  const hex = createHash('sha1').update(`${chunk.topicTitle}\n${chunk.content}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export interface IngestProgress {
  embedded: number;
  skipped: number;
}

/**
 * Embed and upsert chunks into Qdrant. Idempotent: unchanged chunks are skipped, and a
 * re-ingested topic loses any of its old chunks that the new text no longer produces.
 */
export async function ingestChunks(
  chunks: KnowledgeBaseChunk[],
  onProgress: (progress: IngestProgress) => void = () => undefined,
  enrich: ChunkEnricher = () => ({}),
): Promise<IngestProgress> {
  const batchSize = env.maxBatchUpsert;
  await ensureCollection();

  const progress: IngestProgress = { embedded: 0, skipped: 0 };

  // Embedding is the slow step: start the next batch's embedding while this batch upserts.
  const prepare = async (start: number) => {
    const batch = chunks.slice(start, start + batchSize);
    const ids = batch.map(chunkId);
    const stored = await existingIds(ids);
    const pending = batch.map((chunk, i) => ({ chunk, id: ids[i] })).filter(({ id }) => !stored.has(id));
    const vectors = pending.length ? await embedBatch(pending.map(({ chunk }) => chunk.content)) : [];
    return { size: batch.length, pending, vectors };
  };

  let next: ReturnType<typeof prepare> | undefined = chunks.length ? prepare(0) : undefined;
  for (let start = 0; next; start += batchSize) {
    const { size, pending, vectors } = await next;
    next = start + batchSize < chunks.length ? prepare(start + batchSize) : undefined;
    next?.catch(() => undefined);
    progress.skipped += size - pending.length;

    if (pending.length > 0) {
      logger.info({ collection: env.qdrantCollection, records: pending.length }, 'upserting embedded chunks');

      await upsertChunks(pending.map(({ chunk, id }, i) => ({
        id,
        vector: vectors[i],
        payload: getChunkMetadata(chunk, enrich),
      })));
      progress.embedded += pending.length;
    }

    onProgress({ ...progress });
  }

  const idsByTopic = new Map<string, string[]>();
  for (const chunk of chunks) {
    idsByTopic.set(chunk.topicTitle, [...(idsByTopic.get(chunk.topicTitle) ?? []), chunkId(chunk)]);
  }
  for (const [topic, keepIds] of idsByTopic) await deleteStaleTopicChunks(topic, keepIds);

  await bumpCorpusGeneration();
  return progress;
}

export interface IngestJob {
  jobId: string;
  status: 'running' | 'completed' | 'failed';
  stage: 'extracting' | 'chunking' | 'embedding' | 'done';
  pagesDone: number;
  pagesTotal: number;
  total: number;
  embedded: number;
  skipped: number;
  error?: string;
}

// shortcut: job state is in-memory, so it is lost on restart; persist it if jobs must survive deploys.
const ingestJobs = new Map<string, IngestJob>();

function newJob(total: number, stage: IngestJob['stage']): IngestJob {
  const job: IngestJob = { jobId: randomUUID(), status: 'running', stage, pagesDone: 0, pagesTotal: 0, total, embedded: 0, skipped: 0 };
  ingestJobs.set(job.jobId, job);
  return job;
}

/** Run ingestion in the background so a large upload doesn't hold the HTTP request open. */
function startIngestJob(chunks: KnowledgeBaseChunk[]): IngestJob {
  const job = newJob(chunks.length, 'embedding');

  void ingestChunks(chunks, progress => Object.assign(job, progress))
    .then(() => storeTopics(chunks))
    .then(() => {
      job.status = 'completed';
      job.stage = 'done';
      logger.info({ ...job }, 'ingest job completed');
    })
    .catch(error => {
      job.status = 'failed';
      job.error = error instanceof Error ? error.message : 'Ingestion failed';
      logger.error({ err: error, jobId: job.jobId }, 'ingest job failed');
    });

  return job;
}

const pageKey = (topic: string, heading: string) => `${topic}|${heading}`.toLowerCase().replace(/[^a-z0-9|]+/g, ' ');

/** Add the source document and PDF page range to each chunk, looked up from the sections it was cut from. */
function pageEnricher(sections: PdfSection[], document: string): ChunkEnricher {
  const lookup = new Map<string, PdfSection>();
  for (const section of sections) {
    const key = pageKey(section.topic, section.heading);
    if (!lookup.has(key)) lookup.set(key, section);
  }

  return chunk => {
    const found = chunk.sections
      .map(name => lookup.get(pageKey(chunk.topicTitle, name.replace(/\s+\(\d+\/\d+\)$/, ''))))
      .filter((section): section is PdfSection => section !== undefined);
    if (found.length === 0) return { document };
    return {
      document,
      pageStart: Math.min(...found.map(section => section.pageStart)),
      pageEnd: Math.max(...found.map(section => section.pageEnd)),
    };
  };
}

/** Hard cap: any chunk over the limit by the embedder's own tokenizer is split, never truncated. */
async function fitChunks(chunks: KnowledgeBaseChunk[]): Promise<KnowledgeBaseChunk[]> {
  const limit = DEFAULT_CHUNK_OPTIONS.maxChunkTokens;
  const fitted: KnowledgeBaseChunk[][] = new Array(chunks.length);
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < chunks.length) {
      const i = next++;
      const exact = await countTokens(searchableText(chunks[i].content));
      fitted[i] = splitOversizedChunk(chunks[i], limit, exact);
    }
  }));
  return fitted.flat().map((chunk, index) => ({ ...chunk, index: index + 1 }));
}

/** PDF ingestion: extract text and figures with MuPDF, chunk with the usual strategy, embed locally, index in Qdrant. */
function startPdfIngestJob(buffer: Buffer, filename: string, startPage: number, maxPages: number | undefined): IngestJob {
  const job = newJob(0, 'extracting');
  const slug = filename.replace(/\.pdf$/i, '').replace(/[^A-Za-z0-9]+/g, '_');

  void (async () => {
    const imagesDir = resolve(env.ingestImagesDir, slug);
    const cacheFile = resolve(imagesDir, `extraction-${createHash('sha1').update(buffer).digest('hex').slice(0, 12)}-${startPage}-${maxPages ?? 'all'}.json`);
    let extraction: PdfExtraction;
    if (existsSync(cacheFile)) {
      extraction = JSON.parse(await readFile(cacheFile, 'utf8')) as PdfExtraction;
      logger.info({ cacheFile }, 'reusing cached pdf extraction');
    } else {
      extraction = await extractPdf(buffer, {
        start: startPage - 1,
        count: maxPages,
        imagesDir,
        onProgress: (done, total) => Object.assign(job, { pagesDone: done, pagesTotal: total }),
      });
      await mkdir(imagesDir, { recursive: true });
      await writeFile(cacheFile, JSON.stringify(extraction));
    }
    Object.assign(job, { pagesDone: extraction.pages, pagesTotal: extraction.pages, stage: 'chunking' });

    const chunks = await fitChunks(processKnowledgeBase(extraction.markdown));
    logger.info({ filename, pages: extraction.pages, images: extraction.images, chunks: chunks.length }, 'pdf chunked');
    if (chunks.length === 0) throw new Error('PDF contains no extractable topics');

    Object.assign(job, { total: chunks.length, stage: 'embedding' });
    await ingestChunks(chunks, progress => Object.assign(job, progress), pageEnricher(extraction.sections, filename));
    await storeTopics(chunks);
    Object.assign(job, { status: 'completed', stage: 'done' });
    logger.info({ ...job }, 'pdf ingest job completed');
  })().catch(error => {
    job.status = 'failed';
    job.error = error instanceof Error ? error.message : 'Ingestion failed';
    logger.error({ err: error, jobId: job.jobId }, 'pdf ingest job failed');
  });

  return job;
}

export const ingestStatusRoute: RequestHandler = (request, response) => {
  const job = ingestJobs.get(String(request.params.jobId));
  if (!job) {
    response.status(404).json({ error: 'Ingest job not found' });
    return;
  }
  response.json(job);
};

/** Handle one multipart document upload; ingestion runs as a background job. */
async function handleIngestRequest(
  request: Parameters<RequestHandler>[0],
  response: Parameters<RequestHandler>[1],
): Promise<void> {
  try {
    if (!request.file) {
      response.status(400).json({ error: 'Upload one file in field "file"' });
      return;
    }

    const payload = parsePayload(request.body?.payload);

    if (payload === undefined) {
      response.status(400).json({ error: 'payload must be true or false' });
      return;
    }

    const extension = request.file.originalname
      .slice(request.file.originalname.lastIndexOf('.'))
      .toLowerCase();

    if (!allowedExtensions.has(extension)) {
      response.status(400).json({ error: 'Only .txt, .md and .pdf files are supported' });
      return;
    }

    if (extension === '.pdf') {
      if (!payload) {
        response.status(400).json({ error: 'PDF ingestion requires payload=true' });
        return;
      }
      const startPage = Math.max(Number(request.body?.startPage) || 1, 1);
      const maxPages = Number(request.body?.maxPages) > 0 ? Math.trunc(Number(request.body.maxPages)) : undefined;
      const job = startPdfIngestJob(request.file.buffer, request.file.originalname, startPage, maxPages);
      response.status(202).json({ message: 'PDF ingestion started', chunks: 0, jobId: job.jobId });
      return;
    }

    const document = request.file.buffer.toString('utf8');
    const chunks = processKnowledgeBase(document);

    logger.info({
      filename: request.file.originalname,
      chunks: chunks.length,
    }, 'document chunked');

    if (chunks.length === 0) {
      response.status(400).json({
        error: 'Document contains no # topics with ## subheadings',
      });
      return;
    }

    if (payload) {
      const job = startIngestJob(chunks);
      response.status(202).json({
        message: 'Document ingestion started',
        chunks: chunks.length,
        jobId: job.jobId,
      });
      return;
    }

    await storeTopics(chunks);

    logger.info({ filename: request.file.originalname, chunks: chunks.length }, 'document topics stored');

    response.status(201).json({ message: 'Document topics stored successfully', chunks: chunks.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Ingestion failed';
    logger.error({ err: error, message }, 'document ingestion failed');
    response.status(500).json({ error: message });
  }
}

export const ingestRoute: RequestHandler[] = [
  upload.single('file'),
  handleIngestRequest,
];
