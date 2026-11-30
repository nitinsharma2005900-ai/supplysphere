## Summary
Describe the domain module, business workflow, or assessment addressed by this PR.

## Domain Checklist (SupplySphere Governance)
- [ ] **Schema & Migrations**: Migration is sequentially numbered, reversible, and preserves ledger immutability.
- [ ] **Concurrency & Transactions**: Multi-step inventory/production mutations use database transactions and row-level locking (`FOR UPDATE`).
- [ ] **Authorization**: RBAC and resource-level/warehouse/approval-limit checks are enforced server-side.
- [ ] **Idempotency**: Receipts, webhooks, and background jobs handle duplicate requests safely.
- [ ] **Tests**: Unit, API, and failure-path tests added/updated and passing.
- [ ] **No Secrets**: `.env` and credentials are excluded; only `.env.example` updated if needed.
