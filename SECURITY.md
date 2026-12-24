# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in **LedgerCore**, please do **not** open a public GitHub issue with exploit details.

Instead, report it privately via email to **solo15712@gmail.com** with:
- A clear description of the vulnerability and its potential impact.
- Minimal reproduction steps or a proof-of-concept request sequence.
- Affected files, endpoints, or configuration.

You can expect an acknowledgment within **72 hours**, followed by investigation and a fix or mitigation plan once confirmed.

## Supported Versions

| Version | Supported |
| ------- | --------- |
| `0.1.x` | Yes       |

## Core Security Model

LedgerCore is designed around defensive financial-integrity invariants:
- **Atomic Double-Entry Bookkeeping:** Every transfer writes balanced `DEBIT` and `CREDIT` legs inside a single PostgreSQL transaction, enforcing `SUM(DEBITS) === SUM(CREDITS)`.
- **Deadlock-Free Row Locking:** Multi-account operations acquire `SELECT ... FOR UPDATE` locks in deterministic alphabetical account order to prevent race conditions, double-spends, and deadlocks.
- **Idempotency Fingerprinting:** `Idempotency-Key` headers are verified against SHA-256 request payload hashes within the same database transaction (`409 Conflict` on mismatch, cached replay on retry).
- **Signed Webhook Delivery:** Outbound webhooks are signed with `HMAC-SHA256` and dispatched via BullMQ with exponential backoff and a receiver verification endpoint.

## Scope Notes

LedgerCore is currently an early-stage (`v0.1.0`) self-hosted open-source project. Please review environment secrets, TLS termination, and database network access carefully before exposing any deployment to production traffic.
