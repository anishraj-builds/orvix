# ORVIX — Universal Digital Handover System

ORVIX transfers organizational responsibility cleanly when someone leaves, rotates roles, takes temporary leave, or becomes unexpectedly unavailable. It tracks **what needs to continue**, **whether the successor can perform it**, **whether they hold valid scoped access**, and **who owns the work after sign-off**.

## Requirements

- **Node.js**: `>= 22.14.0` (uses native `node:sqlite` `DatabaseSync`; verified on `v22.23.5`)
- **npm**: standard npm lockfile (`package-lock.json`)

## Environment Setup

Copy `.env.example` to `.env` (or configure AI Studio Secrets):

- `GEMINI_API_KEY`: Server-side Google Gemini API key. Never exposed to the browser. When omitted or invalid, NEXUS AI displays **NEXUS is unavailable** and returns HTTP `503`.
- `GEMINI_MODEL`: Gemini model identifier (for example `gemini-4-hydrogen`).
- `APP_URL`: Base URL of the running server (default `http://localhost:3000`).
- `EMAIL_WEBHOOK_URL` / `EMAIL_FROM` *(optional)*: JSON webhook endpoint (`{ to, subject, text, resetUrl }`) for single-use expiring password recovery links. When omitted, password recovery reports honestly that email delivery is unavailable instead of claiming an email was queued.

## Install, Seed, Build & Run

```bash
npm install
npm run seed          # Populates ORVIX Demo Corp (use -- --reset to reset demo records)
npm run lint          # TypeScript check (tsc --noEmit)
npm test              # Runs tenant isolation, permission, passport, and lifecycle verification tests
npm run build         # Builds the React + Vite frontend bundle into dist/
npm start             # Starts the production Express server on port 3000
```

For local development with Vite middleware:

```bash
npm run dev
```

## 5-Minute Demo Walkthrough (ORVIX Demo Corp)

1. Open `/` and click **Experience the Platform** (or visit `/gateway` and select **Explore ORVIX Demo Corp**). All seeded people (`Atlas`, `Cipher`, `Nova`, `Echo`, `Pixel`, `Ember`, `Vector`, etc.) and operations are synthetic demonstration data.
2. On **Home**, check **My Handovers**, **Awaiting My Review**, and **Blocked Transfers**. Inspect **Production Cluster Failover & Point-in-Time Coverage (`HDO-BLKD-...`)**, which is intentionally blocked pending an unresolved critical dependency, a missing scoped Access Passport for `Pixel`, and an independent reviewer sign-off.
3. Resolve the dependency/passport in **Successor & Passports** (issuing a record-bound Access Passport tied to the specific handover/capsule ID), submit evidence as the Successor, then switch role preview to **Manager** (`reviewer !== successor`) to pass verification and **Approve & Complete**.
4. Observe the atomic transfer: permanent handovers reassign responsibilities and open tasks to the successor; temporary handovers create an expiring `temporary_coverages` schedule; and **Certificate PDF** switches from **Pre-Completion Status Report** to the signed-off **Digital Handover Completion Certificate**.
5. Open **NEXUS AI** and run **Prepare this handover** (when `GEMINI_API_KEY` is configured) to see clearance-filtered SQLite keyword retrieval, clickable citations, targeted missing-evidence questions, and an editable preview that saves only after human approval.

## Architecture Notes

- **Database & Retrieval**: Persisted via `node:sqlite` (`data/orvix.sqlite`, excluded from git). Search and NEXUS retrieval use SQLite keyword & server-enforced clearance/record filtering (not pgvector).
- **Identity & Security**: Ordinary workspace views show pseudonymous nicknames, member codes, and deterministic SVG avatars. Legal identities live in `private_identities` behind an audited disclosure endpoint limited to `Organization Head` and `Transition Admin`.
- **Templates**: Corporate (`company`, `government`) is prioritized with full hierarchical approvals and seeded data; Education (`college`, `tech_club`, `ngo`) and Startup (`startup`) templates open empty with on-demand synthetic seeding (`Load Sample Data`) and template-specific workspace entries.
