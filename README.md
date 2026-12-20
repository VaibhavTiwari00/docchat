# vgen (DocChat)

Upload a PDF or text file and ask questions about it. Part 1 is the foundation:
config, logging, database and a health endpoint. There is no AI yet.

## Setup

You need Node.js 26 and Docker.

1. `npm install`
2. Copy `.env.example` to `.env`
3. `docker compose up -d --wait`
4. `npm run migrate`
5. `npm run dev`, then open http://localhost:3000/health

Postgres runs on port 5433, so it does not clash with a local install on 5432.

## Structure

Each request goes `routes` → `controllers` → `services` → `lib`.

## Checks

`npm run lint`, `npm run typecheck`, `npm test`
