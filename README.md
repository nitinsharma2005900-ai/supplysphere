# SupplySphere — Enterprise Supply Chain & Manufacturing Platform

**SupplySphere** is a production-style Manufacturing ERP & Supply Chain Management platform covering Procurement, Supplier Portal, Warehouse & Stock Ledger, Production MRP & Work Orders, Quality Assurance, Dispatch & Shipping Sandbox, Finance Reconciliation, and Incident Simulation.

---

## 1. System Architecture

```mermaid
flowchart LR
  UI["Next.js 15 App Router UI (:3000)"] -->|REST + JWT| API["Node.js / Express API (:4000)"]
  UI -->|MRP & Analytics| PY["Python FastAPI Service (:8000)"]
  API -->|SQL + FOR UPDATE| PG[("PostgreSQL 16 / PGlite")]
  API -->|BullMQ Jobs| RD[("Redis 7 / DB Queue")]
  API -->|HMAC Webhooks| EXT["Supplier & Shipping Sandboxes"]
```

---

## 2. Database Entity-Relationship Diagram

```mermaid
erDiagram
  PLANTS ||--o{ WAREHOUSES : contains
  WAREHOUSES ||--o{ BINS : contains
  SUPPLIERS ||--o{ PURCHASE_ORDERS : fulfills
  PURCHASE_ORDERS ||--o{ PURCHASE_ORDER_LINES : has
  PURCHASE_ORDERS ||--o{ GOODS_RECEIPTS : receives
  ITEMS ||--o{ INVENTORY_BALANCES : stocked_in
  ITEMS ||--o{ STOCK_LEDGER : tracks
  ITEMS ||--o{ BOMS : produces
  BOMS ||--o{ BOM_VERSIONS : versions
  BOM_VERSIONS ||--o{ BOM_LINES : requires
  WORK_ORDERS ||--o{ MATERIAL_RESERVATIONS : reserves
  WORK_ORDERS ||--o{ PRODUCTION_BATCHES : outputs
  PRODUCTION_BATCHES ||--o{ QUALITY_INSPECTIONS : inspected_by
  PRODUCTION_BATCHES ||--o{ DISPATCH_LINES : shipped_in
  PURCHASE_ORDERS ||--o{ INVOICES : billed_by
```

---

## 3. End-to-End Business Workflow

```mermaid
flowchart TD
  A["Supplier Registration"] --> B["Purchase Requisition & Quote"]
  B --> C["PO Creation & Approval Limit Check"]
  C --> D["Supplier Acceptance & ETA"]
  D --> E["Idempotent Goods Receipt & Stock Ledger"]
  E --> F["BOM Validation & Python MRP"]
  F --> G["Atomic Material Reservation (FOR UPDATE)"]
  G --> H["Work Order Release & Consumption"]
  H --> I["Production Batch & QA Queue"]
  I --> J{"QA Pass / Hold?"}
  J -->|Held/Rejected| K["Dispatch Blocked (409)"]
  J -->|Authorized Release| L["Dispatch Manifest & Tracking"]
  L --> M["Finance Verification & Simulated ACH"]
```

---

## 4. Demo Accounts (Password: `Supply@2026`)

| Role | Email | Home Portal | Key Capabilities |
| :--- | :--- | :--- | :--- |
| **Procurement Officer** | `procurement@supplysphere.io` | `/procurement` | Suppliers, Requisitions, POs (Limit `$50,000`), PDF |
| **Supplier Partner** | `supplier@supplysphere.io` | `/supplier` | Assigned POs, Accept & ETA, Submit Invoices |
| **Warehouse Operator** | `warehouse@supplysphere.io` | `/warehouse` | Balances, Idempotent Receipts, Adjustments, QR/CSV |
| **Production Planner** | `planner@supplysphere.io` | `/planning` | BOMs, Work Orders, Reservations, Python MRP, Traceability |
| **Quality Inspector** | `quality@supplysphere.io` | `/quality` | QA Checklists, Pass/Hold/Fail, Authorized Release |
| **Finance Officer** | `finance@supplysphere.io` | `/finance` | Invoice Verification, Simulated ACH (Limit `$150,000`) |
| **Executive Ops** | `executive@supplysphere.io` | `/dashboard` | Organization KPIs, High-Value Approvals (`$500,000`), Incidents |

---

## 5. Quick Start (Local Development)

### Prerequisites
- Node.js `v22+`
- Python `3.13+`
- *(Optional for container mode)* Docker & Docker Compose

### 1. Environment Setup
```bash
cp .env.example .env
```
By default, `USE_PGLITE=true` and `REDIS_ENABLED=false` allow running the full PostgreSQL SQL engine locally without external binaries. For Docker/Production, set `USE_PGLITE=false` and `REDIS_ENABLED=true`.

### 2. Install Dependencies
```bash
npm --prefix backend install
npm --prefix frontend install
pip install -r python-services/requirements.txt
```

### 3. Run Services
```bash
# Terminal 1: Express API (:4000) + Auto-Migrate & Seed
npm run dev:backend

# Terminal 2: Python FastAPI MRP & Analytics (:8000)
npm run dev:python

# Terminal 3: Next.js Frontend (:3000)
npm run dev:frontend
```
- **Web App**: `http://localhost:3000`
- **Swagger UI**: `http://localhost:4000/api/docs`
- **Python FastAPI Docs**: `http://localhost:8000/docs`

### 4. Docker Compose Stack (Assessment 09 & 14)
```bash
docker compose up --build -d
```

---

## 6. Automated Test Suites

```bash
# Backend Unit, API, Concurrency & Security Tests (Vitest + Supertest)
npm --prefix backend test

# Python MRP & Analytics Tests (pytest + TestClient)
python -m pytest -c python-services/pytest.ini python-services/tests -v

# Frontend Production Build & Typecheck
npm --prefix frontend run build

# End-to-End Browser Tests (Playwright)
npx --prefix frontend playwright test
```

---

## 7. All 15 Mandatory Assessments Checklist

| # | Assessment | Implementation | Verification |
| :--- | :--- | :--- | :--- |
| 01 | Manufacturing Frontend | Next.js 15 App Router, 12 pages, 6+ role portals, Tailwind + Framer Motion + Recharts | `next build` + Playwright E2E |
| 02 | Manufacturing Backend APIs | Express REST APIs (`/api/v1/*`) with Zod validation & safe error handling | `backend/tests/supplysphere.test.ts` |
| 03 | Supply Chain Database | `backend/migrations/001_initial_schema.sql` with `CHECK`, `UNIQUE`, FKs, indexes | Migrations + Seed + Supertest |
| 04 | Industrial Authorization | JWT + refresh rotation, RBAC, warehouse permissions, `approval_limit` checks | Supertest 401/403 tests |
| 05 | Python MRP & Planning | `python-services/app/mrp_engine.py` (shortages, reorder, OLS forecast, capacity) | `pytest` + `/api/v1/mrp/benchmark` |
| 06 | FastAPI Operations Analytics | `python-services/app/analytics_engine.py` (scorecards, aging, yield, downtime) | `pytest` + `/dashboard` charts |
| 07 | Production Workflow Engine | `production.routes.ts` + `dispatch.routes.ts` (`FOR UPDATE`, QA hold blocking) | Concurrency & QA hold tests |
| 08 | Supply Chain Integrations | HMAC-SHA256 webhooks, shipping sandbox, QR/barcode scan, validated CSV import | Webhook HMAC & CSV tests |
| 09 | Docker Manufacturing Stack | `backend/Dockerfile`, `frontend/Dockerfile`, `python-services/Dockerfile`, `docker-compose.yml` | Compose config + healthchecks |
| 10 | Git Domain Governance | `CODEOWNERS`, `.github/pull_request_template.md`, sequential migrations | Repo governance files |
| 11 | Manufacturing CI/CD | `.github/workflows/ci-cd.yml` (test, lint, audit, Docker build, staging, gated prod) | GitHub Actions workflow |
| 12 | Inventory & Production Testing | Concurrency race test, idempotent receipts, unit conversions, QA holds | Vitest + pytest + Playwright |
| 13 | Manufacturing API Docs | Swagger UI (`/api/docs`), `openapi.ts`, `postman/SupplySphere.postman_collection.json` | Live Swagger + Postman |
| 14 | Manufacturing Deployment | `infra/nginx.conf`, `infra/backup-restore.sh`, private `internal` Docker network | Nginx + backup script |
| 15 | Incident Simulation | `incidents.routes.ts` + `/incidents` UI + dead-letter job retry | Incident simulate/recover test |

---

## 8. Known Limitations & Mocks
- **Local PGlite & In-Process Queue Fallback**: When Docker/PostgreSQL/Redis are not installed on the host, local dev uses embedded PostgreSQL (`@electric-sql/pglite`) and a DB-backed job queue. Production Docker Compose uses `postgres:16-alpine` and `redis:7-alpine`.
- **External Integrations**: Supplier webhooks, shipping freight quotes, and ACH payment settlements use deterministic sandbox mocks as specified in the project brief.
- **Cloud Deployment**: Infrastructure manifests (`docker-compose.yml`, `infra/nginx.conf`, `infra/backup-restore.sh`, CI/CD) are ready for cloud VM deployment; live cloud hosting requires external VM/DNS provisioning and TLS certificates.
