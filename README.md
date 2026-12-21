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
