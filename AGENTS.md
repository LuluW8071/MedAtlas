# Agent Guide

## Structure

- Root is Bun `1.3.14` workspace: `client/` is Next.js, `server/` is Express/TypeScript API.
- Server entrypoint is `server/src/main.ts`; routes are wired there. OpenAPI source is `server/src/schemas/api.ts` plus `server/src/docs/swagger.ts`.
- Services live under `server/src/service/` (ingest, chunker, retrieve, topic_match, auth, appointments); LangGraph agent logic lives under `server/src/agent/` (nodes, prompts as `.md`, tools).
- Agent graph: fast_cache_probe, truncate_history (only when the transcript exceeds `HISTORY_TOKEN_BUDGET`; model calls then see just the verbatim tail, the stored thread is untouched), router (it first skips its LLM for an exact follow-up click or whole-message greeting/thanks/ack, but not while a clarification is pending), then chitchat, cache_lookup + retrieve + response_refiner, or booking. Router decides the route; booking is a short bounded tool loop (max 6 model steps): it saves details to Redis (`bkmem:<thread>`, 1 h TTL, per person), looks up bookings, must call `ask_confirmation` and get a later user reply before any book, cancel, reschedule or health-note write (gated in code, `agent/tools/booking_context.ts`), and takes dates only as ISO 8601 (`YYYY-MM-DDTHH:mm`, appointment timezone). State persists in Mongo via the checkpointer. A running summary of older user turns is built alongside each turn in `service/agent.ts` and read by the next turn's router.
- Retrieval is local Qdrant (dense + BM25) plus Cohere rerank; Dense+native `qdrant/bm25` hybrid. Embeddings come from local llama-server; Pinecone no longer embeds (legacy `/pinecone/*` routes remain).
- Saved health notes (`health_context`) are AES-256-GCM encrypted with `HEALTH_DATA_KEY` (base64, 32 bytes; unset disables them) and only reachable through the signed-in `userId` the server passes in `configurable`, never a typed name or email.
- Accounts, sessions, conversation ownership and appointments live in MongoDB (`users`, `sessions`, `thread_owners`, `appointments` collections); there is no SQLite.
- `dist/` and `.next/` are generated; never edit them. Server build also copies prompt `.md` files into `dist/`.

## Commands

- Install: `bun install`
- Run client and server: `bun run dev`
- Verify all TypeScript and builds: `bun run typecheck && bun run build`
- Server-only checks: `bun run --cwd server typecheck` and `bun run --cwd server build`
- Tests: from `server/`, `bun test ./tests` (all) or `bun test ./tests/chunker.test.ts` (one file). Use `./tests`: plain `tests/` also matches stale compiled copies in `dist/tests`. `bunx tsx --test` fails without a real Node install because the tests import `node:test` hooks that bun's shim only supports under `bun test`.
- No lint configuration exists; use `git diff --check` alongside typecheck/build.

## Runtime

- Copy `.env.example` to `.env`; environment loading is relative to current working directory.
- Embedding needs `llama-server -hf luluw/embeddinggemmatext2-65k-en-ne-trim-GGUF:Q4_K_M -c 4096 --batch-size 1024 --ubatch-size 1024 -t 4 -ngl 999 --host 0.0.0.0 --port 8080 --embedding --pooling mean --parallel 4 --flash-attn on` on `EMBEDDING_URL` (default `http://127.0.0.1:8080`; `EMBEDDING_MODEL` is only a label). After switching embedding model, drop the Qdrant collection and re-ingest. Agent switches live in `server/src/config/agent_config.ts`; reranking needs `COHERE_API_KEY`; Mongo needs `MONGODB_URI`. Failures occur when operations run, not at startup. `tsx watch` does not reload `.env`; restart after changing it.
- Tests that touch Mongo (`auth`, `appointment_operations`) use a throwaway `medatlas_test_*` database and drop it afterwards; they need `docker compose up -d mongo` (or any local Mongo on `MONGODB_URI`).
- `server/tests/` holds only `*.test.ts`; runnable live eval scripts are in `server/scripts/`.
- Swagger UI is `/docs`; OpenAPI JSON is `/docs.json`. Confirm `server/src/main.ts` before trusting stale README endpoints.
- Compose Redis binds host `6380` to container `6379`; it stores topic titles (`topics` key) for fuzzy topic scoping and the semantic answer cache (Redis 8 vector sets, `semcache:*`; cosine threshold in `agent_config.ts`, negated queries bypass it). The exact-match answer cache is in Mongo. Compose Qdrant binds host `127.0.0.1:6335` to container `6333`. Compose Mongo (`mongo:8`) binds `127.0.0.1:27017`. Compose also defines `llama` (CPU ik-llama embedder from `luldoubleu/ik-llama-server-mod:cpu`, port 8080, model file mounted from git-ignored `./models/`), `server` (4000) and `client` (3000) with CPU/memory limits; `docker compose up -d redis qdrant mongo llama` for infra only, stop any host llama-server/mongod first (port clashes). The server container mounts `server/.env`; `NEXT_PUBLIC_API_URL` is baked into the client image at build.
- Ingest is a background job (`POST /pinecone/ingest`, `GET /pinecone/ingest/:jobId`); chunk ids are deterministic so re-ingesting skips stored chunks. Chunks are sized in embedder tokens (default 960 max, estimated, then capped exactly via llama-server `/tokenize`; embedder slot is 1024 tokens). Dense vectors use Qdrant TurboQuant 4-bit (needs Qdrant >= 1.19). Changing chunker output changes ids and forces full re-embedding (local compute).

## Evals

- Anything calling Gemini (judges, RAGAS, rerank evals) must rotate all keys in `GEMINI_API_KEYS`, never just the first. In TS use `decisions()` from `src/service/gemini_decisions.ts`; in Python rotate keys per batch (see `scripts/ragas_eval.py`).
- Every eval that takes more than a few minutes must checkpoint partial results to disk as it goes (every ~10 cases or one batch) and support resuming, so a crash or tunnel drop loses nothing. `router_eval.ts --resume` and `ragas_eval.py` do this; copy the pattern for new evals.
- Never use `pkill -f` / `pgrep -f` with a pattern that appears in your own shell command; it kills the shell. Find PIDs with `ps` and kill them by number.

## Conventions

- Use shared Pino `logger` from `server/src/config/logger.ts`; do not add `console.*` calls.
- Keep route modules focused on wiring; follow existing service-layer handling and HTTP error mapping.
- Keep Zod runtime schemas and OpenAPI registration synchronized to avoid contract drift.
