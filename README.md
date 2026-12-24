# LedgerCore — Idempotent FinTech Payment & Double-Entry Ledger Engine

[![Live Demo](https://img.shields.io/badge/Live_Demo-ledger.iranmatrixhub.online-10B981?style=for-the-badge)](https://ledger.iranmatrixhub.online)
[![API Docs](https://img.shields.io/badge/API_Docs-Swagger_UI-2563EB?style=for-the-badge)](https://ledger.iranmatrixhub.online/api/docs)

> **Live Demo:** [https://ledger.iranmatrixhub.online](https://ledger.iranmatrixhub.online) | **API Docs:** [https://ledger.iranmatrixhub.online/api/docs](https://ledger.iranmatrixhub.online/api/docs) | **License:** [MIT](./LICENSE)

Production-grade FinTech ledger and payment core built with **NestJS**, **Next.js 15 (App Router)**, **PostgreSQL (ACID + Row-Level Locking)**, **Prisma**, **Redis**, and **BullMQ**.

## Why This Architecture Matters
- **Strict Double-Entry Bookkeeping:** Every transaction writes balanced `DEBIT` and `CREDIT` legs inside a single atomic PostgreSQL transaction. Global invariant `SUM(DEBITS) === SUM(CREDITS)` is verified in real time.
- **Deadlock-Free Concurrency Control:** Multi-account transfers acquire `SELECT ... FOR UPDATE` locks in deterministic alphabetical account order—preventing double-spending and deadlocks under parallel load.
- **Atomic Idempotency Keys:** Enforces `Idempotency-Key` with SHA-256 request fingerprinting persisted in the same DB transaction (`409 Conflict` on payload mismatch, instant cached replay on retries).
- **Signed Webhooks with Retry Queue:** Dispatches `HMAC-SHA256` signed webhooks via BullMQ with exponential backoff and includes a live receiver/verifier endpoint.
- **Live Concurrency Attack Simulator:** Built-in UI lab that fires up to 50 parallel debit requests against a single wallet to prove zero negative balances and zero duplicate charges.

## Quick Start (Docker)
```bash
cp .env.example .env
docker compose up --build -d
```
- **Dashboard:** `http://localhost:3020`
- **API & Swagger Docs:** `http://localhost:4020/api/docs`
## Roadmap & Maintainer Focus
Active maintenance priorities for upcoming releases:
- Expand automated concurrency, deadlock, and fault-injection integration tests against PostgreSQL.
- Harden webhook retry / dead-letter queue (DLQ) inspection and replay tooling.
- Improve OpenAPI schema documentation and end-to-end PR review checks in CI.
- Add structured audit-log export and account reconciliation checks.

## Contributing & Security
- See [CONTRIBUTING.md](./CONTRIBUTING.md) for local setup and pull request guidelines.
- See [SECURITY.md](./SECURITY.md) for vulnerability reporting and security invariants.

## License
Licensed under the [MIT License](./LICENSE). Copyright (c) 2026 Alireza Ghadiri.
