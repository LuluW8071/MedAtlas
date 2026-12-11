import 'dotenv/config';

function optionalEnv(name: string, fallback?: string): string | undefined {
  return process.env[name] ?? fallback;
}

function positiveIntegerEnv(name: string, fallback: number): number {
  const value = Number(optionalEnv(name));

  return Number.isInteger(value) && value > 0 ? value : fallback;
}

const geminiKeys = (optionalEnv('GEMINI_API_KEYS') ?? '').split(',').map(key => key.trim()).filter(Boolean);

export const env = {
  port: positiveIntegerEnv('PORT', 4000),
  clientUrl: optionalEnv('CLIENT_URL', 'http://localhost:3000')!,
  redisUrl: optionalEnv('REDIS_URL', 'redis://127.0.0.1:6380')!,
  mongoUri: optionalEnv('MONGODB_URI', 'mongodb://127.0.0.1:27017')!,
  mongoDbName: optionalEnv('MONGODB_DB_NAME', 'medatlas')!,
  appointmentTimezone: optionalEnv('APPOINTMENT_TIMEZONE', 'Asia/Kathmandu')!,
  /** Base64 of 32 random bytes (openssl rand -base64 32). Without it the health notes feature is off and nothing is stored. */
  healthDataKey: optionalEnv('HEALTH_DATA_KEY'),

  pineconeApiKey: optionalEnv('PINECONE_API_KEY'),
  qdrantUrl: optionalEnv('QDRANT_URL', 'http://127.0.0.1:6335')!,
  qdrantCollection: optionalEnv('QDRANT_COLLECTION', 'medatlas')!,
  embeddingDimensions: positiveIntegerEnv('EMBEDDING_DIMENSIONS', 1024),

  embeddingUrl: optionalEnv('EMBEDDING_URL', 'http://127.0.0.1:8080')!,
  embeddingModel: optionalEnv('EMBEDDING_MODEL'),
  /** Optional instruction prefixes for embedders that need them (EmbeddingGemma: 'title: none | text: ' and 'task: search result | query: '). */
  /** Per-input token cap applied before embedding; keep below the llama-server slot context (-c divided by --parallel). */
  embeddingMaxTokens: positiveIntegerEnv('EMBEDDING_MAX_TOKENS', 1000),
  embeddingDocPrefix: optionalEnv('EMBEDDING_DOC_PREFIX', '')!,
  embeddingQueryPrefix: optionalEnv('EMBEDDING_QUERY_PREFIX', '')!,
  ingestImagesDir: optionalEnv('INGEST_IMAGES_DIR', 'data/ingest_images')!,
  maxBatchUpsert: positiveIntegerEnv('MAX_BATCH_UPSERT', 96),
  embeddingDelayMs: positiveIntegerEnv('EMBEDDING_DELAY_MS', 15000),
  /** Candidates fetched by hybrid search and sent to the reranker. */
  retrieveTopK: positiveIntegerEnv('RETRIEVE_TOP_K', 15),
  /** Chunks kept after reranking and sent to the writer. */
  topK: positiveIntegerEnv('TOP_K', 5),
  /** Gemini reranker only (scores run 0 to 4): drop reranked chunks scoring below this. 0 disables. Calibrated on the Gale eval: 1.0 keeps 99% of relevant chunks and drops 58% of the rest. */
  rerankMinScore: Math.max(Number(optionalEnv('RERANK_MIN_SCORE', '1.0')) || 0, 0),

  cohereApiKey: optionalEnv('COHERE_API_KEY'),
  cohereRerankModel: optionalEnv('COHERE_RERANK_MODEL', 'rerank-v3.5')!,
  /** Gemini Decisions by default; RERANKER=cohere switches to Cohere. */
  reranker: (optionalEnv('RERANKER', 'gemini') === 'cohere' ? 'cohere' : 'gemini') as 'cohere' | 'gemini',
  geminiApiKeys: geminiKeys,
  historyTokenBudget: positiveIntegerEnv('HISTORY_TOKEN_BUDGET', 3000),
  answerCacheTtlSeconds: positiveIntegerEnv('ANSWER_CACHE_TTL_SECONDS', 7 * 24 * 60 * 60),

  googleClientId: optionalEnv('GOOGLE_CLIENT_ID'),
  googleClientSecret: optionalEnv('GOOGLE_CLIENT_SECRET'),
  googleRedirectUri: optionalEnv('GOOGLE_REDIRECT_URI'),

  modelProvider: (optionalEnv('MODEL', 'cloud') === 'local' ? 'local' : 'cloud') as 'local' | 'cloud',
  localBaseUrl: optionalEnv('LOCAL_BASE_URL', 'http://localhost:8000')!,
  localApiKey: optionalEnv('LOCAL_API_KEY', 'sk-local')!,
  localModel: optionalEnv('LOCAL_MODEL', 'K2-Horizon-7B-Q4_K_M-80k')!,

  logLevel: optionalEnv('LOG_LEVEL', 'info')!,
} as const;
