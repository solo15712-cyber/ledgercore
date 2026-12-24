# Contributing to LedgerCore

Thank you for your interest in contributing to **LedgerCore**!

## Development Setup

```bash
cp .env.example .env
docker compose up --build -d
```

- **Dashboard:** `http://localhost:3020`
- **API & Swagger Docs:** `http://localhost:4020/api/docs`

## How to Contribute

1. **Issues:** Open a clear issue describing the bug, reproduction steps, or proposed enhancement before large changes.
2. **Branches:** Fork the repository and create a focused branch from `main` (e.g., `fix/idempotency-header` or `feat/webhook-dlq`).
3. **Commits:** Follow Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).
4. **Pull Requests:**
   - Keep PRs scoped to a single logical change.
   - Preserve double-entry balance and locking invariants (`SELECT ... FOR UPDATE` deterministic ordering).
   - Ensure CI (`LedgerCore CI`) passes builds and tests before requesting review.

## License

By contributing to LedgerCore, you agree that your contributions will be licensed under the [MIT License](./LICENSE).
