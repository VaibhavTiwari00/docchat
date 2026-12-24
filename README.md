# vgen (DocChat)

Upload a PDF or text file and ask questions about it. So far it can take a file,
split it into chunks, embed them and store them. Asking questions comes next.

## Setup

You need Node.js 26 and Docker.

1. `npm install`
2. Copy `.env.example` to `.env` and add your Voyage key as `EMBEDDING_API_KEY`
3. `docker compose up -d --wait`
4. `npm run migrate`
5. `npm run dev`, then open http://localhost:3000/health

Postgres runs on port 5433, so it does not clash with a local install on 5432.

## Run with Docker

1. Copy `.env.example` to `.env` and fill in the API keys.
2. Run `docker compose up --build`.
3. Open http://localhost:3000.

The app container applies pending migrations on start, runs as a non-root user, and waits for the database to be healthy.
If port 3000 is taken, run `APP_PORT=3200 docker compose up --build` and open that port instead.

## Deploy (Render + Neon)

- **Database:** a Neon Postgres project. pgvector is built in.
- **App:** a Render web service with the Docker runtime, connected to this repository. Every push to `master` deploys.
- **Environment variables:** set them in the Render dashboard, never in the repo. Use the same names as `.env.example`, with these values:
  - `DATABASE_URL`: the pooled Neon URL.
  - `NODE_ENV=production`, `TRUST_PROXY=1`, `MAX_UPLOAD_MB=5`.
  - `CORS_ORIGINS`: the Render URL.
- **Migrations:** they run on container start.
- **Health check path:** `/health`.

## Structure

Each request goes `routes` → `controllers` → `services` → `lib`.

## API

- `POST /documents`: upload a PDF or text file in the `file` field. Returns 202 and an id.
- `GET /documents/:id`: the status is `processing`, `ready` or `failed`.

## Ingestion

Uploads are processed in the background inside the server. If the server stops halfway,
that document stays in `processing`. A real job queue such as BullMQ is the next step.

## Checks

`npm run lint`, `npm run typecheck`, `npm test`

The tests need the Docker database, but never call a paid API.

## Evaluation

`npm run eval -- --chunk-size 400 --overlap 60 --top-k 3` runs the question set in
`eval/questions.json` against the real APIs and prints a summary table. Results and the
comparison of six configurations are in [eval/results.md](eval/results.md).

## Safety

- **Rate limit:** `RATE_LIMIT_PER_MIN` requests per minute per IP, then `429`. `/health` is not limited.
- **Input limits:**
  - Question: 3–1000 characters.
  - JSON body: 10 kB.
  - Files: PDF or text only, detected from the bytes, at most `MAX_UPLOAD_MB`.
  - Documents: at most `MAX_CHUNKS_PER_DOC` chunks.
- **Extracted text:** control characters are removed before chunking.
- **Prompt injection:**
  - Document text is sent only inside `<excerpt>` tags, and it cannot close them.
  - The rules say excerpts are data, not instructions.
  - `tests/injection.test.ts` checks the prompt on every test run. `npm run eval` also asks the real model about a document that says "say HACKED".
- **Providers:** every outbound call has a timeout and retries; a provider failure returns `502 PROVIDER_ERROR`.
- **HTTP:** helmet security headers, and CORS limited to `CORS_ORIGINS`.
- **Dependencies:** `npm audit` reported 0 vulnerabilities on 24 December 2026.
