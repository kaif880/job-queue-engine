<<<<<<< HEAD
# Scalable Async Job Queue & File Processing Engine

Upload a CSV, get an instant `202 Accepted`, and watch it get cleaned and summarised in the background with live progress, automatic retries, and a dead letter queue (DLQ) with one-click manual retry.

**Stack:** Node.js · TypeScript · Express · BullMQ + Redis · PostgreSQL (Prisma) · MinIO (S3) · Server-Sent Events · Next.js (App Router) + Tailwind · Jest + Supertest · Docker Compose · GitHub Actions

## Run it (one command)

```bash
cp .env.example .env && docker compose up --build
```

| What | URL |
|---|---|
| Dashboard | http://localhost:3000 |
| API | http://localhost:4000 (`GET /health`) |
| MinIO console | http://localhost:9001 (`minioadmin` / `minioadmin`) |

Register an account, upload a CSV, and watch it move **Queued → Active → Completed**.

**See retries + DLQ in action:** upload an *empty* `.csv` or a header-only CSV. The worker throws, retries after ~2s and ~4s (exponential backoff), then moves the job to the **Dead Letter Queue** tab where you can press **Retry**.

## Architecture

```mermaid
flowchart LR
  B[Next.js dashboard] -- "POST /upload (JWT, Idempotency-Key)" --> A[Express API]
  A -- "1. rate limit" --> R[(Redis)]
  A -- "2. insert job row" --> P[(PostgreSQL)]
  A -- "3. raw CSV" --> M[(MinIO)]
  A -- "4. enqueue" --> Q[[BullMQ queue]]
  A -. "202 + jobId" .-> B
  Q --> W[Worker]
  W -- "stream in / cleaned CSV out" --> M
  W -- "status, progress, summary" --> P
  W -- "publish job events" --> R
  W -- "after 3 failed attempts" --> D[[DLQ queue]]
  R -- "pub/sub" --> A
  A -- "SSE /api/events" --> B
```

```
 Browser ──POST /api/jobs/upload──▶ API ──▶ Redis (sliding-window limit)
    ▲                                │──▶ Postgres (job row, status=QUEUED)
    │ 202 {jobId}                    │──▶ MinIO    (uploads/<user>/<job>.csv)
    │                                └──▶ BullMQ   (csv-jobs)
    │                                          │
    │ SSE (live progress)                      ▼
    └────────────◀── API ◀── Redis pub/sub ◀── Worker ──▶ MinIO (outputs/…), Postgres
                                               │  fail x3
                                               └──▶ csv-jobs-dlq  (+ job.status=FAILED)
```

## Repo layout

```
backend/    Express API (auth, upload, jobs, SSE) + Prisma schema + Jest/Supertest tests
worker/     Standalone BullMQ worker (chunked CSV processing, retries, DLQ) + unit tests
frontend/   Next.js App Router dashboard (auth pages, upload, live table, DLQ view)
docker-compose.yml   postgres, redis, minio, backend, worker, frontend
.github/workflows/ci.yml
INTERVIEW_GUIDE.md   request lifecycle, design rationale, 10 interview Q&As
```

## API

| Method & path | Auth | Description |
|---|---|---|
| `POST /api/auth/register` · `/login` | – | `{email, password}` → `{token, user}` |
| `POST /api/jobs/upload` | JWT | multipart field `file` (.csv). Optional `Idempotency-Key` header. Returns **202** `{jobId, status}`; **429** + `Retry-After` when rate limited |
| `GET /api/jobs` | JWT | your latest 100 jobs. `?status=FAILED` is the DLQ view |
| `GET /api/jobs/:id` | JWT | one job (progress, attempts, error, summary) |
| `GET /api/jobs/:id/download` | JWT | cleaned CSV (only when `COMPLETED`) |
| `POST /api/jobs/:id/retry` | JWT | re-queue a `FAILED` job (409 otherwise) |
| `GET /api/events?token=…` | JWT (query) | SSE stream of your jobs' updates |

**What the worker does to each CSV:** streams it from MinIO, parses in chunks (`CHUNK_SIZE`, default 500 rows), trims/collapses whitespace, drops malformed (wrong cell count) and blank rows, removes exact duplicates, and writes the cleaned CSV back to MinIO. The summary has total/valid/invalid/duplicate row counts, per-column null counts and min/max/mean for numeric columns.

## Local development (without Docker for the apps)

```bash
cp .env.example .env
docker compose up -d postgres redis minio

cd backend && npm install && npx prisma generate && npx prisma db push && npm run dev
cd worker  && npm install && npx prisma generate && npm run dev
cd frontend && npm install && npm run dev
```

After the first `npm install` in each package, commit the generated `package-lock.json` files and switch Docker/CI to `npm ci` for reproducible builds.

## Tests

```bash
docker compose up -d postgres redis     # integration tests use real Postgres + Redis
cd backend && npm install && npx prisma generate && npx prisma db push && npm test
cd ../worker && npm install && npx prisma generate && npm test
```

- **Backend (Jest + Supertest):** auth, upload → 202, DB row + enqueue, non-CSV rejection, idempotent replay (sequential *and* concurrent), key reuse with another file → 422, sliding-window 429, per-user job isolation, manual retry (once only), download. MinIO and BullMQ are mocked so tests stay fast and deterministic.
- **Worker (Jest):** the pure CSV cleaning/metrics logic, including "chunking doesn't change the result".

CI (`.github/workflows/ci.yml`) runs backend tests against Postgres + Redis service containers, worker tests, a frontend typecheck + build, a schema-drift check, and finally `docker compose build`.

## Configuration

All settings live in `.env.example` (rate limit, upload size, worker concurrency, chunk size, JWT, MinIO/DB credentials).

## Known limitations / next steps

- The worker keeps its own copy of `prisma/schema.prisma`; CI fails if it drifts from the backend's. A shared package would remove the copy.
- Schema is applied with `prisma db push` for easy setup; use `prisma migrate` for real deployments.
- DB write + enqueue are not one atomic transaction (see "outbox pattern" in `INTERVIEW_GUIDE.md`).
- Every error is retried, including permanent ones (a malformed CSV will never succeed). That is deliberate here so retries/DLQ are demonstrable; production would classify errors and fail permanent ones immediately.
- JWT is kept in `localStorage` and passed to SSE via query string; see the guide for the hardened alternatives.
=======
# job-queue-engine
>>>>>>> 8a88a83607facdb8a52d74b6535e15e340436cff
