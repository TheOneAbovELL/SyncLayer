<div align="center">

# SyncLayer

**An offline-first, real-time collaborative workspace.**  
Documents, projects, and tasks in one place that keeps working when your connection does not, and never silently overwrites anyone.

![License](https://img.shields.io/badge/license-MIT-blue.svg)
![Node](https://img.shields.io/badge/node-22.x-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![MongoDB](https://img.shields.io/badge/MongoDB-Replica_Set-47A248?logo=mongodb&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-Pub%2FSub-DC382D?logo=redis&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

[Overview](#overview) • [Core Capabilities](#core-capabilities) • [Architecture & Sync Engine](#architecture--sync-engine) • [Repository Structure](#repository-structure) • [Quick Start](#quick-start) • [Security](#security--multi-tenancy) • [Testing](#testing--verification) • [Documentation](#documentation)

</div>

---

![SyncLayer Project Board](docs/images/board.png)

## Overview

Most web applications treat offline support as an afterthought—caching static assets while dropping mutations or overwriting concurrent edits via naive Last-Write-Wins (LWW) timestamps. **SyncLayer** is engineered from the ground up around deterministic conflict resolution, local-first durability, and explicit sync guarantees.

Whether a user loses connectivity on a flight or two teammates edit the same specification and task board simultaneously, SyncLayer preserves local state in IndexedDB, synchronizes changes deterministically upon reconnection, and surfaces true field-level conflicts rather than discarding work.

| Real-Time Co-Editing | Project Timeline | Dark Mode UI |
| :---: | :---: | :---: |
| ![Collaborative Editor](docs/images/editor.png) | ![Project Timeline](docs/images/timeline.png) | ![Dark Mode Interface](docs/images/dark.png) |

---

## Core Capabilities

| Capability | Engineering Implementation |
| :--- | :--- |
| **Conflict-Free Document Co-Editing** | Powered by **Yjs CRDTs** and **TipTap**, supporting live multi-user cursors, local IndexedDB persistence (`y-indexeddb`), snapshot version history, and non-destructive version restore. |
| **Offline-First Task & Board Sync** | Mutation outbox queue with idempotent creation keys, optimistic UI updates, and a **field-level three-way merge** engine that resolves non-overlapping edits and flags genuine collisions. |
| **Honest Sync State Indicators** | UI sync badges transition to *"Synced"* **only after** the backend confirms durable persistence in the MongoDB replica set—never prematurely on optimistic local writes. |
| **Strict Multi-Tenancy & RBAC** | Workspace-scoped data isolation with role-based and project-level access control enforced uniformly across REST endpoints, WebSocket channels, full-text search, and file attachments. |
| **Hardened Account Security** | Short-lived JWT access tokens, rotating refresh tokens with automatic reuse detection and family revocation, TOTP two-factor authentication (2FA), and strict Content Security Policy (CSP) headers. |
| **Production-Ready Operations** | Six-service Docker Compose topology with health checks, durable background worker queue, automated backup/restore scripts, and a TLS-enabled production proxy profile. |

---

## Architecture & Sync Engine

### System Topology

```text
┌──────────────────────────────────────────────────────────────────────┐
│  React 18 SPA (Vite, TanStack Query, TipTap, Yjs CRDT, IndexedDB)    │
│  └── Service Worker (Offline Asset Caching & Background Sync)        │
└──────────────────────────────────┬───────────────────────────────────┘
                                   │ HTTPS + WSS
┌──────────────────────────────────▼───────────────────────────────────┐
│  Reverse Proxy (nginx / Caddy TLS)                                   │
│  └── Static Bundle Delivery, Strict CSP Headers, API/WS Routing      │
└──────────────────────────────────┬───────────────────────────────────┘
                                   │
┌──────────────────────────────────▼───────────────────────────────────┐
│  Node.js 22 / Express API & WebSocket Gateway                        │
│  ├── REST API (Zod Validation, RBAC Middleware, Rate Limiting)       │
│  └── WS Gateway (Yjs Binary Sync, Presence, Room Authorization)      │
└───────────────┬──────────────────────────────────┬───────────────────┘
                │                                  │
┌───────────────▼───────────────┐  ┌───────────────▼───────────────────┐
│  Redis                        │  │  MongoDB Replica Set              │
│  ├── Ephemeral Presence       │  │  ├── Multi-Document Transactions  │
│  └── Cross-Node Pub/Sub       │  │  ├── Yjs Update & Snapshot Store  │
└───────────────────────────────┘  │  └── Durable Outbox Job Queue     │
                                   └───────────────┬───────────────────┘
                                                   │
                 ┌─────────────────────────────────┼───────────────────┐
                 │                                 │                   │
┌────────────────▼──────────────┐  ┌───────────────▼───────────────────┐
│  File Storage                 │  │  Background Worker Service        │
│  └── Local Disk or S3-Compat  │  │  └── Email Outbox, Reminders,     │
└───────────────────────────────┘  │      & Scheduled Trash Purge      │
                                   └───────────────────────────────────┘
```

### How Sync & Conflict Resolution Work

1. **Rich-Text Documents (CRDTs):**  
   Edits in the TipTap editor are encoded as Yjs binary state updates and immediately persisted to browser `IndexedDB`. When online, updates stream over an authenticated WebSocket room. Reconnecting clients exchange state vectors to merge divergent offline edits mathematically without conflicts.
2. **Structured Entities — Tasks & Projects (Three-Way Merge):**  
   Offline task mutations (status, priority, assignee, due date, title) are recorded in a client-side mutation queue alongside their base revision vector. On reconnect:
   - Each mutation carries a client-generated `idempotencyKey` to prevent duplicate creation on network retries.
   - The server compares the incoming payload against the base version and current database state at the **field level**.
   - Disjoint field edits merge automatically; same-field collisions return structured conflict metadata so the user can inspect and resolve them explicitly.

---

## Repository Structure

SyncLayer is organized as an npm workspaces monorepo:

```text
SyncLayer/
├── apps/
│   ├── api/                 # Node 22 + Express REST API, WebSocket gateway & background worker
│   └── web/                 # React 18 SPA, TipTap/Yjs editor, IndexedDB store & service worker
├── packages/
│   └── shared/              # Shared TypeScript types, Zod validation schemas & RBAC permission matrix
├── infrastructure/
│   └── docker/              # Multi-stage Dockerfiles, nginx configs & Caddy TLS reverse proxy
├── scripts/                 # Environment secret generator, backup/restore & operational utilities
├── docs/                    # Architecture Decision Records (ADRs), specs, diagrams & final reports
├── docker-compose.yml       # Local full-stack 6-service orchestration
├── docker-compose.prod.yml  # Production HTTPS/TLS stack configuration
└── START-SyncLayer.bat      # One-click Windows + WSL2 Docker launcher
```

---

## Quick Start

### Prerequisites

- **Docker Engine** with **Docker Compose v2** (recommended)
- *Or* **Node.js 22+** and **npm 10+** for local standalone execution

### Option 1: Docker Compose (Recommended — Full 6-Service Stack)

**Windows (Docker Engine in WSL2):**
```powershell
node scripts\make-env.mjs     # One-time setup: generates .env with cryptographically random secrets
.\START-SyncLayer.bat         # Builds containers, waits for health checks, opens http://localhost:18080
```

**Linux / macOS / Any Docker Host:**
```bash
node scripts/make-env.mjs
docker compose up -d --build --wait
```

Once healthy, navigate to **`http://localhost:18080`**, register an account, and click **Explore a sample workspace** to load pre-populated projects, documents, and tasks.

### Option 2: Local Development (Without Docker)

Run the API and frontend directly with Node 22 (automatically provisions an ephemeral in-memory MongoDB replica set):

```bash
npm install
npm run dev:api   # Starts Express API + WebSocket server
npm run dev:web   # Starts Vite dev server with HMR
```

### Production Deployment (HTTPS)

For production deployments with automated TLS certificate management via Caddy, hardened environment variables, and persistent volume mounts, use [`docker-compose.prod.yml`](docker-compose.prod.yml) and follow the [Deployment Guide](docs/15-OPERATIONS/DEPLOYMENT-GUIDE.md).

---

## Security & Multi-Tenancy

- **Authentication & Session Lifecycle:** Passwords hashed with Argon2/bcrypt; short-lived JWT access tokens paired with HTTP-only rotating refresh tokens. Detecting a previously used refresh token triggers immediate revocation of the entire token family.
- **Two-Factor Authentication:** RFC 6238 TOTP support with recovery codes.
- **Authorization Enforcement:** Every resource query filters by `workspaceId` and verifies membership roles (`Owner`, `Admin`, `Member`, `Viewer`) at the service layer across HTTP routes, WebSocket room joins, search queries, and signed file downloads.
- **Transport & Browser Hardening:** Strict `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, CORS allowlisting, and request rate limiting.

---

## Testing & Verification

Run the full static analysis, unit/integration test suite, production build, and Playwright end-to-end tests:

```powershell
# Type-checking, linting, unit/integration tests, and production bundle verification
npm run typecheck ; npm run lint ; npm test ; npm run build

# End-to-end browser tests (offline transitions, multi-tab CRDT sync, conflict resolution)
npm run e2e -w @synclayer/web
```

For verified test coverage metrics, benchmark results, and documented edge cases, review the [Final Engineering Delivery Report](docs/17-FINAL-REPORTS/FINAL-ENGINEERING-DELIVERY-REPORT.md) and [Known Limitations](KNOWN_LIMITATIONS.md).

---

## Documentation

| Document | Description |
| :--- | :--- |
| **[Master Guide (PDF)](docs/17-FINAL-REPORTS/SyncLayer_v1.1.0_Master_Guide.pdf)** | Comprehensive walkthrough of product design, system architecture, trade-offs, code tour, and demo script. |
| **[Operational Handover](docs/17-FINAL-REPORTS/FINAL-HANDOVER.md)** | Runbooks for starting, stopping, monitoring, backing up, and restoring the production stack. |
| **[Deployment Guide](docs/15-OPERATIONS/DEPLOYMENT-GUIDE.md)** | Step-by-step instructions for HTTPS setup, environment configuration, and S3 storage integration. |
| **[V1.1 Product Analysis](docs/01-PRODUCT/V1.1-PRODUCT-ANALYSIS.md)** | Scope decisions, implemented features, and architectural rationale for deferred items. |
| **[Final Engineering Delivery Report](docs/17-FINAL-REPORTS/FINAL-ENGINEERING-DELIVERY-REPORT.md)** | Verification matrix detailing tested guarantees and residual constraints. |

---

## Tech Stack

- **Frontend:** TypeScript, React 18, Vite, Tailwind CSS, TanStack Query, TipTap, Yjs (`y-indexeddb`, `y-websocket`), Service Workers
- **Backend:** Node.js 22, Express, WebSockets (`ws`), Zod, MongoDB (Replica Set), Redis
- **Infrastructure & Tooling:** Docker Compose, nginx, Caddy, Vitest, Playwright, npm Workspaces

---

## License

This project is open source and available under the [MIT License](LICENSE).
