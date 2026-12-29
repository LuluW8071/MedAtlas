# MedAtlas

MedAtlas is a medical chatbot. You ask about a condition or a treatment, and it answers from a reference book you've loaded into it, with links to the passages it used. It can also book, move and cancel appointments in the same chat.

It isn't a medical device. Answers can be wrong, so check anything important with a clinician.

## What it does

- Answers questions from your own documents and shows the source passages next to the answer
- Suggests a follow-up question, and gives more detail when you click "Tell me more"
- Books, reschedules and cancels appointments, and always asks before changing anything
- Remembers answers, so repeat questions come back quickly
- Checks new answers against their sources and withdraws the ones they don't back up (needs a Gemini key)
- Keeps your chat history, with email or Google sign-in
- Has an axolotl that covers its eyes while you type your password

## Running it

You need [Bun](https://bun.sh) 1.3 or newer, and Docker.

**1. Install and create your config**

```bash
bun install
cp server/.env.example server/.env
```

**2. Pick a chat model in `server/.env`**

For OpenAI, keep `MODEL=cloud` and add your key. It isn't in the example file, so add the line yourself:

```dotenv
OPENAI_API_KEY=sk-...
```

To use your own model, set `MODEL=local`, then point `LOCAL_BASE_URL` at an OpenAI-compatible server such as llama.cpp and put the model's name in `LOCAL_MODEL`.

**3. Download the embedding model**

Get `embeddinggemma2-65k-en-ne-trim-Q4_K_M.gguf` from [Hugging Face](https://huggingface.co/luluw/embeddinggemmatext2-65k-en-ne-trim-GGUF) and put it in a `models/` folder at the root of the project. It's about 110 MB, and Docker runs it on the CPU.

**4. Start everything**

```bash
docker compose up -d     # Redis, Qdrant, MongoDB and the embedding server
bun run dev              # website and API
```

**5. Load a document**

The bot has nothing to answer from until you give it something to read. It takes `.pdf`, `.md` and `.txt` files up to 200 MB. Markdown and text files need a `#` heading for each topic and `##` headings for the sections inside it.

```bash
curl -X POST http://localhost:4000/pinecone/ingest -F "file=@./my-book.pdf"
```

You get a job ID back. A big book takes a while, and you can check on it here:

```bash
curl http://localhost:4000/pinecone/ingest/<jobId>
```

If it stops halfway, load the same file again. Anything already stored is skipped.

Then open <http://localhost:3000> and create an account.

## Settings worth knowing

All of these go in `server/.env`. Restart the API after changing them, because it doesn't reload the file by itself. `server/.env.example` has more.

| Setting | What it's for |
| --- | --- |
| `GEMINI_API_KEYS` | Ranks search results and checks answers against their sources. Separate several keys with commas |
| `RERANKER` | `gemini` or `cohere`. Cohere also needs `COHERE_API_KEY`. Without a key, search still works but the ranking is rougher |
| `REASONING_ROUTER` | How long the bot thinks about what you're asking: `none`, `low` or `medium`. `none` is fastest |
| `SEMANTIC_CACHE` | Reuses an answer when a question is only worded differently. Set it to `false` if you get answers to the wrong question |
| `APPOINTMENT_TIMEZONE` | Defaults to `Asia/Kathmandu` |
| `HEALTH_DATA_KEY` | Encrypts saved health notes. No notes are saved without it. Create one with `openssl rand -base64 32` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Google sign-in |

## How a message gets answered

```mermaid
flowchart TD
    A[Your message] --> B{Answered before?}
    B -- yes --> F[Suggest a follow-up]
    B -- no --> C{What is it?}
    C -- small talk --> D[Reply]
    C -- appointment --> E[Booking]
    C -- unclear --> Q[Search, then answer or ask]
    C -- medical question --> S[Search the documents]
    S --> W[Write the answer]
    Q --> W
    W --> G[Check it against the sources]
    G --> F
```

Search looks for both meaning and exact words, then a second model puts the results in order. If you name a specific condition, it looks under that topic first.

For bookings, the details you give are kept in Redis for an hour. The code blocks any change until you've replied to a confirmation question, so the model can't book something by itself.

The agent is built with LangGraph and lives in `server/src/agent`. You can switch some steps off in `server/src/config/agent_config.ts`.

## Where things are

```text
client/              Next.js website
server/src/agent     the agent: its steps, prompts and booking tools
server/src/service   search, document loading, accounts, appointments
server/scripts       evaluation scripts
server/tests         tests
```

MongoDB holds accounts, chats, appointments and saved answers. Qdrant holds the document search index. Redis holds topic names, booking details and the cache for reworded questions.

While it's running, the API docs are at <http://localhost:4000/docs>.

## Working on it

```bash
bun run typecheck
bun run build                       # stop `bun run dev` first
cd server && bun test ./tests       # some tests need MongoDB running
```

`AGENTS.md` covers the finer details and conventions.

## If something goes wrong

- **A port is already in use.** Docker uses 6380 (Redis), 6335 (Qdrant), 27017 (MongoDB) and 8080 (embeddings). Stop your own MongoDB or llama-server if you have one running.
- **You changed the embedding model.** Delete the Qdrant collection and load your documents again. If the new model has a different vector size, update `EMBEDDING_DIMENSIONS` too.
- **You want to put it online.** Ingest and collection routes need an account listed in `ADMIN_EMAILS` (public signup is refused for those emails), and the API listens on this machine only unless `HOST` says otherwise. Rate limits are per process, so set `trust proxy` behind a reverse proxy.

## License

[MIT](LICENSE)
