# Interview Guide

Use this to explain the project in 5 minutes on a whiteboard, then survive the follow-ups.

## 1. The 30-second pitch

> "Users upload CSVs that can be large. Processing inline would block the HTTP request, so the API validates, stores the raw file, records a job and returns **202 Accepted** in milliseconds. A separate worker process pulls jobs from a **BullMQ/Redis** queue, streams the file in chunks, retries with exponential backoff, and dead-letters jobs that keep failing. Progress is pushed to the browser over **SSE**. Postgres is the source of truth for job state; MinIO holds the files."

## 2. Exact request lifecycle

**Upload (`POST /api/jobs/upload`)**
1. **Auth**: JWT verified (`requireAuth`) → `req.userId`.
2. **Rate limit**: Redis sliding-window Lua script keyed by user. Over the limit → `429` + `Retry-After`. Done *before* the body is parsed so abusive calls are cheap.
3. **Parse + validate**: multer reads the file into memory (size capped, `.csv` only).
4. **Idempotency**: if `Idempotency-Key` exists, look up `(userId, key)`. Found → return the same `202` + `jobId` (`Idempotent-Replay: true`). Same key with a *different* file hash → `422`.
5. **Insert job row** (`QUEUED`). The unique `(userId, idempotencyKey)` index makes concurrent duplicates safe: one insert wins, losers catch the unique violation and replay the winner.
6. **Store raw CSV** in MinIO, then **enqueue** `{jobId, userId}` in BullMQ. If either step fails the row is marked `FAILED` (no ghost jobs).
7. **Return `202 {jobId}`** + `Location: /api/jobs/:id`.

**Processing (worker)**
1. BullMQ hands the job to the worker (concurrency from env). Status → `ACTIVE`, `attempts` recorded.
2. Streams the object from MinIO → `csv-parse` → batches of `CHUNK_SIZE` rows → `CsvCleaner` (trim, drop malformed/blank, de-dupe, running metrics) → streams cleaned CSV to MinIO (multipart upload through a `PassThrough`).
3. After each chunk: progress = bytes read / file size → written to Postgres and **published to Redis pub/sub**.
4. Success → `COMPLETED`, `progress=100`, `outputKey` + summary saved.
5. Failure → BullMQ schedules a retry (`2s`, `4s`: exponential backoff, max 3 attempts). The `failed` handler marks the job `QUEUED` with the error between attempts; on the final failure it marks `FAILED` and adds an entry to the **DLQ queue**.

**Live updates**
Worker `PUBLISH job-events` → API process (subscribed) → writes `event: job` to every open SSE connection belonging to that user. The browser merges the event into its table; on every (re)connect it re-fetches the list so nothing is lost.

**Manual retry**: `POST /:id/retry` does an atomic `UPDATE … WHERE status='FAILED'` (compare-and-set), clears the DLQ entry, re-enqueues, and publishes `QUEUED`.

## 3. Why each choice

**HTTP 202 Accepted**: the work isn't done when we respond; 202 says "accepted for processing". Keeps API latency tiny and independent of file size, avoids request timeouts, and lets API and workers scale separately. The client gets a `jobId` to poll or listen on.

**Idempotency-Key**: networks retry and users double-click. Without it, one upload = N jobs = duplicated work. The key is stored on the job row with a unique index, so the **database enforces** exactly-once creation even under concurrency (a check-then-insert in code alone is racy). Hashing the file catches a client bug that reuses a key for different content.

**BullMQ (Redis)**: gives retries, exponential backoff, concurrency, delayed jobs, stalled-job recovery and events out of the box, so I don't hand-roll a queue on Postgres. It's simple to run (Redis is already there for rate limiting and pub/sub).

**DLQ**: a job that failed 3 times needs a human. Moving it aside stops it clogging or hot-looping the main queue, keeps the payload + reason for inspection, and enables a controlled replay (the retry button). The dashboard lists them from Postgres (`status=FAILED`); the BullMQ DLQ holds the raw record for ops tooling.

**Sliding-window rate limiter**: a fixed window allows a 2× burst at the window boundary (10 at 0:59 and 10 at 1:00). A sliding window counts requests in the *last N seconds*, so it's smooth and accurate. Implemented with a sorted set (score = timestamp) in a **Lua script** so trimming, counting and adding are atomic across API instances.

**SSE instead of WebSockets**: updates are one-directional (server → browser). SSE is plain HTTP, auto-reconnects, works through most proxies and is far simpler. Redis pub/sub bridges worker → API so it works with multiple API instances.

**Postgres + MinIO**: files are big and don't belong in a relational DB; Postgres stores metadata/state (queryable, transactional, source of truth). Redis is *not* the source of truth, only transport.

**Streaming + chunking**: memory stays flat regardless of file size; progress comes for free from bytes read.

## 4. Ten likely cross-questions

**1. Why not process the CSV inside the upload request?**
It blocks a server connection for the whole duration, risks proxy/client timeouts, loses work if the request dies, and couples API scaling to processing load. A queue decouples them and gives retries.

**2. What happens if the worker crashes mid-job?**
BullMQ holds a lock renewed by the worker. If it dies, the lock expires, the job is detected as *stalled* and moved back to waiting for another worker (counted against `maxStalledCount`). My processing is safe to re-run: it recomputes everything and overwrites the same output key. At-least-once delivery + idempotent processing.

**3. Is this exactly-once?**
No. Queues give at-least-once. Exactly-once *effect* comes from idempotent design: idempotency key on creation, deterministic output key per job, state set (not incremented) in the DB.

**4. What if the DB insert succeeds but enqueue fails (or the API crashes between them)?**
I mark the job `FAILED` on a caught error. A hard crash between the two leaves a `QUEUED` row with no queue entry. The fix is the **transactional outbox**: write the job and an "outbox" row in one DB transaction, and have a relay publish to the queue. A cheaper alternative is a periodic sweeper that re-enqueues old `QUEUED` jobs.

**5. How does the sliding window differ from fixed window / token bucket / leaky bucket?**
Fixed window is cheap but bursts at boundaries. Sliding window log (mine) is exact but stores one entry per request (fine at this scale; a sliding window *counter* approximates it with two counters). Token bucket allows controlled bursts with a steady refill rate. Leaky bucket smooths output to a constant rate. Pick based on whether bursts are acceptable.

**6. Why Lua in Redis?**
Redis runs a script atomically. Without it, two API instances could both read count=9, both add, and exceed the limit. Lua also makes it one round trip.

**7. How would you scale this to 100× load?**
Run more worker replicas (BullMQ distributes jobs; raise `WORKER_CONCURRENCY`), more API replicas behind a load balancer (stateless; SSE fan-out already goes through Redis pub/sub), upload directly to MinIO with presigned URLs so files bypass the API, add PgBouncer for connections, and use Redis Cluster or separate Redis instances for queue vs rate limit.

**8. Why not a Postgres-based queue (`SKIP LOCKED`) or Kafka/SQS?**
`SKIP LOCKED` is great for small systems and avoids a Redis dependency but I'd need to build retries/backoff/stall handling. Kafka is for high-throughput event streams and replay, overkill for task processing. SQS is a fine managed alternative with built-in DLQ and visibility timeouts; BullMQ gives similar semantics self-hosted.

**9. How do you handle a poison message (a file that always fails)?**
Bounded attempts with exponential backoff, then the DLQ, so it can't block other work. In this project every error is retried to make the behaviour demonstrable; in production I'd classify errors: permanent ones (malformed CSV, validation) fail immediately via BullMQ's `UnrecoverableError` (I already use it for a missing record), transient ones (network, S3 5xx) are retried.

**10. What are the security concerns?**
JWTs in `localStorage` are exposed to XSS (hardened option: httpOnly + SameSite cookie, with CSRF protection). `EventSource` can't send headers so I pass the token in the query string, which can end up in logs (better: short-lived, single-use SSE ticket, or a fetch-based stream). Also: bcrypt-hashed passwords, same error for bad email/password, per-user job isolation (every query filters by `userId`), upload size and type limits, rate limiting on uploads (I'd add it to login to stop brute force), and virus scanning for untrusted files.

**Bonus: "How would you test the worker end to end?"**
Spin up Redis, Postgres and MinIO (Testcontainers or the compose file), enqueue a job with a fixture file, wait for `COMPLETED`, assert on the output object and summary. For retries, use a fixture that fails and assert the attempt count and DLQ entry. I unit-test the pure cleaning logic and integration-test the API with the queue/storage mocked.

## 5. Things to say proactively (shows maturity)

- "Postgres is the source of truth; Redis is transport. If Redis loses data, I can rebuild from the `jobs` table."
- "SSE events are best-effort; the client re-syncs on reconnect, so a missed event is harmless."
- "The retry endpoint uses compare-and-set so a double click can't enqueue twice."
- "Known gaps I'd fix next: outbox pattern, error classification, presigned direct uploads, migrations instead of `db push`."
