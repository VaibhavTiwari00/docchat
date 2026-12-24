# DocChat web

The browser app for the DocChat API: upload a PDF or text file, then ask questions and get
streamed answers that cite their pages. React, TypeScript and Vite.

## Setup

Needs Node.js 26.

```bash
cd web
npm install
cp .env.example .env.local   # then set VITE_API_URL
npm run dev                  # http://localhost:5173, uses the API
npm run dev:mock             # no backend needed: a fake API runs in the browser
```

The API must allow this origin: keep `CORS_ORIGINS=http://localhost:5173` in the API's `.env`
(the API's `.env.example` already has it).

## Settings

| Variable             | Default             | Meaning                                                                         |
| -------------------- | ------------------- | ------------------------------------------------------------------------------- |
| `VITE_API_URL`       | empty (same origin) | Base URL of the DocChat API, such as `http://localhost:3000`                    |
| `VITE_USE_MOCK`      | `false`             | `true` answers every request in the browser with fake data                      |
| `VITE_MAX_UPLOAD_MB` | `10`                | Upload limit checked in the browser; keep it equal to the API's `MAX_UPLOAD_MB` |

Vite copies every `VITE_` value into the built JavaScript, where anyone can read it. Never put
keys or other secrets in them. `src/lib/env.ts` checks the values when the app starts.

## Scripts

| Command             | What it does                                    |
| ------------------- | ----------------------------------------------- |
| `npm run dev`       | Development server with hot reload              |
| `npm run dev:mock`  | The same, with the fake API (loads `.env.mock`) |
| `npm run build`     | Type-checks, then builds to `dist/`             |
| `npm run preview`   | Serves `dist/` on http://localhost:4173         |
| `npm run typecheck` | TypeScript only                                 |
| `npm run lint`      | ESLint and Prettier check                       |
| `npm run format`    | Formats every file with Prettier                |
| `npm test`          | Vitest; no test calls a real API                |

## Mock mode

With `VITE_USE_MOCK=true` the header shows **Mock data**. A normal build leaves the mock's code
out entirely. Fake documents and conversations are kept in `sessionStorage`, so a reload keeps
them. Every document answers from a fictional employee handbook: ask about leave, hotel limits,
core hours, the handbook version or a lost laptop.

Magic words lead to the unhappy paths:

| Where      | Word                   | Result                                                                         |
| ---------- | ---------------------- | ------------------------------------------------------------------------------ |
| File name  | `fail`                 | Processing ends as failed                                                      |
| File name  | `ratelimit`            | 429, rate limited                                                              |
| Question   | `unknown`              | "I couldn't find this in the document." with no sources                        |
| Question   | `slow`                 | Slow search and slow tokens, to try Stop                                       |
| Question   | `fail`                 | An `error` event halfway through the answer                                    |
| Question   | `interrupt`            | The connection drops halfway through the answer                                |
| Question   | `unavailable`          | 502, AI provider error                                                         |
| Question   | `ratelimit`            | 429, rate limited                                                              |
| Question   | `xss`                  | An answer full of HTML and a `javascript:` link, which must show as plain text |
| Agent mode | a digit or `calculate` | Adds a `calculator` tool call                                                  |

A magic word counts only as a whole word: `will-fail.pdf` works, `failure.pdf` does not.

## Structure

```text
src/
  api/          API contract (Zod schemas and types), transport, answer stream client
  api/mock/     the fake API used in mock mode and tests
  components/   UI shared by the screens
  features/     upload/ and chat/ screens
  hooks/        reusable React hooks
  lib/          settings and small helpers
  styles/       theme.css (all design tokens), base.css, fonts.css
```

## Restyling

Every colour, font, size, space, line and timing is a CSS variable in `src/styles/theme.css`,
and components use only those variables, so a new look starts there. Light and dark colours
are both in that file.

## Backend status

The API does not have Part 6 yet (conversations, agent mode and tool events). Until it does,
the real API sends no `meta` or `tool` events and `done` has no `toolCalls`, and the app works
without them. Mock mode sends all of them.
