<div align="center">

# SyncLayer

### An Offline-First, Real-Time Collaborative Workspace

**Documents, projects, and tasks in one place — designed to keep working when your connection does not, and to never silently overwrite anyone's work.**

![Node.js](https://img.shields.io/badge/Node.js-22.x-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![MongoDB](https://img.shields.io/badge/MongoDB-Replica_Set-47A248?logo=mongodb&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-Pub%2FSub-DC382D?logo=redis&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

[Overview](#overview) · [Features](#core-capabilities) · [Architecture](#architecture) · [Synchronization](#how-synchronization-works) · [Security](#security--multi-tenancy) · [Quick Start](#quick-start) · [Testing](#testing--verification) · [Documentation](#documentation)

</div>

---

![SyncLayer Project Board](docs/images/board.png)

<div align="center">

**One workspace. Multiple collaborators. Reliable state — online or offline.**

</div>

## Overview

Modern collaborative applications must do more than update a shared interface in real time. They must preserve work across network interruptions, reconcile concurrent changes, enforce access boundaries, and communicate clearly when data has—or has not—reached the server.

**SyncLayer** is an offline-first, real-time collaborative workspace for documents, projects, and tasks. It is engineered around local persistence, deterministic synchronization, explicit conflict handling, and server-enforced authorization.

Many applications treat offline support primarily as asset caching. SyncLayer takes a broader approach: user changes are preserved locally, queued structured mutations are reconciled after reconnection, and concurrent document edits are synchronized through a CRDT-based collaboration model.

For structured records such as tasks, SyncLayer uses field-level three-way merging. Independent changes can be combined, while conflicting edits to the same field are surfaced rather than silently discarded.

### The engineering problem

A collaborative workspace has to answer some difficult questions:

- What happens when a user edits a document while disconnected?
- How should simultaneous edits from multiple collaborators be reconciled?
- How can a retry avoid creating the same task twice?
- What happens when two users change different fields of the same task?
- How can the interface distinguish a locally saved change from one durably stored by the server?
- How can workspace permissions be consistently enforced across HTTP, WebSocket, search, and file access?

SyncLayer brings these concerns into one application architecture.

## At a Glance

| Area | Approach |
|---|---|
| Collaborative documents | TipTap with Yjs CRDT synchronization |
| Local document persistence | IndexedDB through `y-indexeddb` |
| Offline task operations | Persistent client-side mutation outbox |
| Conflict handling | Field-level three-way merge |
| Duplicate task protection | Client-generated ID on task creation |
| Synchronization feedback | Server-confirmed persistence states |
| Multi-tenancy | Workspace-scoped authorization and RBAC |
| Real-time communication | Authenticated WebSocket gateway |
| Presence and messaging | Redis Pub/Sub |
| Persistent application data | MongoDB replica set |
| Background operations | Durable worker queue |
| Deployment | Docker Compose with an HTTPS/TLS profile, or Vercel |

## Core Capabilities

### 1. Real-Time Collaborative Documents

SyncLayer provides a collaborative rich-text editing experience built with **TipTap** and **Yjs**.

Multiple users can work on the same document while receiving updates and collaborator awareness in real time.

**Capabilities include:**

- Concurrent multi-user document editing.
- Yjs CRDT-based update reconciliation.
- Live collaborator cursors and presence.
- Local document persistence through IndexedDB.
- Synchronization over authenticated WebSocket connections.
- Document version history.
- Snapshot-based version restoration.
- Non-destructive recovery of previous document versions.

**How it works:** Editor changes are represented as Yjs updates and persisted locally. When a connection is available, updates are exchanged through the WebSocket gateway and persisted by the backend. Reconnecting clients exchange state information to reconcile divergent document states.

![SyncLayer Collaborative Editor](docs/images/editor.png)

### 2. Offline-First Tasks

Boards and tasks of projects already opened on the device stay usable when the network is unavailable.

**Capabilities include:**

- Task creation and editing.
- Task status and priority changes.
- Assignee and due-date updates.
- Optimistic interface updates.
- Offline change queuing.
- Automatic synchronization when connectivity returns.

Creating or changing projects, comments, files, dependencies and bulk edits needs a connection.

**How it works:** Changes that cannot reach the server wait in a queue in the browser, with the values the user saw when making them. When connectivity returns, the browser reads the latest task, merges field by field and sends the result.

### 3. Field-Level Three-Way Conflict Resolution

A central design decision in SyncLayer is to use different synchronization strategies for documents and structured records.

For task changes made offline, SyncLayer compares three versions:

1. **Base state** — the version the client originally observed.
2. **Local state** — the user's changes made locally.
3. **Remote state** — the latest version stored on the server.

The merge process evaluates changes at the field level rather than replacing the entire record.

For example:

| Field | Base | Local Change | Remote Change | Merge Outcome |
|---|---|---|---|---|
| Title | API Integration | API Refactoring | Unchanged | Local change can be applied |
| Priority | Medium | Unchanged | High | Remote change is retained |
| Due date | 10 Dec | 12 Dec | Unchanged | Local change can be applied |
| Status | In Progress | Completed | Blocked | Same-field conflict |

Changes to independent fields are merged automatically. When both sides modified the same field differently, the server's value is kept and the user is shown both.

The merge runs in the browser. The server protects each update with a version number and refuses a stale one (`409 Conflict`), after which the browser reads the task again and re-merges.

### 4. Honest Synchronization State

A local update is not the same as a server-persisted update.

SyncLayer distinguishes between local persistence, queued work, active synchronization, confirmed persistence, and conflict or failure states.

| State | Meaning |
|---|---|
| **Local** | The change has been saved locally. |
| **Pending** | The change is waiting to be sent to the server. |
| **Syncing** | The synchronization request is being processed. |
| **Synced** | The backend has confirmed successful persistence. |
| **Conflict** | Concurrent changes require explicit handling. |
| **Failed** | The operation could not be completed and may require retry or intervention. |

The interface reports **Synced** only after the backend confirms persistence. An optimistic local update alone is not treated as proof of successful synchronization.

### 5. Workspace-Level Multi-Tenancy and RBAC

SyncLayer uses workspace-scoped data isolation and role-based access control.

The workspace roles are:

| Role | General Access |
|---|---|
| **Owner** | Full workspace control, including deletion and ownership transfer |
| **Admin** | Workspace settings and members |
| **Manager** | Creating and managing projects |
| **Member** | Creating and editing tasks, documents, comments and files |
| **Guest** | Reading only, within what has been shared |

Projects can additionally be private, with their own **Manager**, **Editor** and **Viewer** roles.

Authorization is enforced server-side across REST endpoints, WebSocket room joins, project and task operations, search queries, and file access. The frontend is not treated as the security boundary.

### 6. Authentication and Account Security

The application includes multiple layers of authentication and session protection:

- Password hashing with Argon2id.
- Short-lived JWT access tokens.
- HTTP-only refresh-token cookies.
- Refresh-token rotation.
- Refresh-token reuse detection.
- Token-family revocation.
- TOTP-based two-factor authentication.
- Recovery codes.
- Request rate limiting.
- CORS origin allowlisting.
- Strict Content Security Policy and browser security headers.

### 7. Background Processing

Background work is separated from interactive API requests through a worker service and durable job queue.

The worker handles:

- Email outbox processing.
- Task reminders.
- Scheduled trash cleanup.

On Vercel no worker process runs: email is sent right after the request, and the other jobs run with site traffic and a daily scheduled request.

### 8. File Storage

SyncLayer supports configurable file storage: local persistent storage, S3-compatible object storage, or the database (the default on Vercel, up to 4 MB per file). Storage configuration is managed through environment variables and the deployment profile.

## Product Experience

The workspace brings collaborative editing and project organization into one interface.

| Collaborative Editor | Project Timeline | Dark Mode |
|:---:|:---:|:---:|
| ![Collaborative Editor](docs/images/editor.png) | ![Project Timeline](docs/images/timeline.png) | ![Dark Mode](docs/images/dark.png) |

The project board is shown at the top of this README. The screenshots are stored in [`docs/images/`](docs/images/).

## Architecture

SyncLayer is organized as an npm workspaces monorepo. The application separates the browser client, reverse proxy, API and WebSocket gateway, persistent data stores, file storage, and background worker.

### System Topology

```text
┌──────────────────────────────────────────────────────────────────────┐
│  CLIENT                                                              │
│  React 18 SPA · Vite · TanStack Query · TipTap · Yjs · IndexedDB     │
│  └── Service Worker: Offline App-Shell Caching                       │
└──────────────────────────────────┬───────────────────────────────────┘
                                   │ HTTPS + WSS
┌──────────────────────────────────▼───────────────────────────────────┐
│  REVERSE PROXY                                                       │
│  nginx / Caddy TLS                                                   │
│  └── Static Delivery · Security Headers · API & WebSocket Routing   │
└──────────────────────────────────┬───────────────────────────────────┘
                                   │
┌──────────────────────────────────▼───────────────────────────────────┐
│  APPLICATION                                                         │
│  Node.js 22 / Express API & WebSocket Gateway                        │
│  ├── REST API: Zod Validation · RBAC · Rate Limiting                │
│  └── WebSocket: Yjs Sync · Presence · Room Authorization             │
└──────────────────┬────────────────────────────────┬──────────────────┘
                   │                                │
┌──────────────────▼──────────────┐  ┌──────────────▼──────────────────┐
│  Redis                          │  │  MongoDB Replica Set            │
│  ├── Ephemeral Presence         │  │  ├── Application Data            │
│  └── Cross-Node Pub/Sub         │  │  ├── Yjs Updates & Snapshots      │
└─────────────────────────────────┘  │  └── Durable Outbox Job Queue    │
                                     └──────────────┬──────────────────┘
                                                    │
                         ┌──────────────────────────┼──────────────────┐
                         │                          │                  │
              ┌──────────▼──────────┐    ┌──────────▼──────────────┐
              │ File Storage        │    │ Background Worker       │
              │ Local Disk / S3     │    │ Email Outbox             │
              │                     │    │ Reminders                │
              │                     │    │ Scheduled Trash Purge   │
              └─────────────────────┘    └─────────────────────────┘
```

### Component Responsibilities

| Component | Responsibility |
|---|---|
| React SPA | Application interface and user interactions |
| TanStack Query | Server-state fetching and caching |
| TipTap | Rich-text editing interface |
| Yjs | Shared collaborative document state |
| IndexedDB | Browser-side document persistence |
| Service Worker | Caches the application files so the interface loads offline |
| Express | REST API and application business logic |
| WebSocket Gateway | Real-time document synchronization and presence |
| MongoDB | Persistent application data, document updates, snapshots, and durable jobs |
| Redis | Ephemeral presence and cross-node Pub/Sub |
| Background Worker | Email outbox, reminders, and scheduled cleanup |
| nginx / Caddy | Static delivery, reverse proxy, security headers, and TLS |
| File Storage | Local disk, S3-compatible object storage, or MongoDB |

## How Synchronization Works

SyncLayer deliberately uses separate synchronization models for collaborative documents and structured application entities.

### Document Synchronization: Yjs CRDT

```text
       USER A                         USER B
          │                              │
          ▼                              ▼
     TipTap Editor                  TipTap Editor
          │                              │
          ▼                              ▼
       Yjs State                      Yjs State
          │                              │
          ▼                              ▼
       IndexedDB                      IndexedDB
          │                              │
          └────────────┐  ┌──────────────┘
                       ▼  ▼
                    WebSocket
                        │
                        ▼
                 Sync Gateway
                        │
                        ▼
                     MongoDB
                        │
                        ▼
              Persisted Yjs Updates
```

**Lifecycle:**

1. A user edits a document in TipTap.
2. The edit updates the shared Yjs document state.
3. The local document state is persisted through IndexedDB.
4. When online, updates are transmitted through an authenticated WebSocket room.
5. The server processes and persists document updates.
6. Connected collaborators receive the corresponding changes.
7. Reconnecting clients exchange state vectors and reconcile divergent document states.

Yjs provides the CRDT data model used to merge concurrent document updates. The application is responsible for transport, persistence, authorization, and lifecycle management.

### Task Synchronization: Offline Queue and Three-Way Merge

```text
             User Action
                  │
          Network Available?
             /         \
           Yes          No
           │             │
           ▼             ▼
      Send with      Queue in browser
    task version     with values seen
                         │
                 (connection returns)
                         ▼
                Read current task
                         │
                         ▼
          Three-Way Merge (in browser)
                         │
                   ┌─────┴─────┐
                   │           │
                   ▼           ▼
            Unchanged by   Same field changed
            others: send   by both: keep the
                   │       server's, tell user
                   ▼
          Server checks version
          (409: read and merge again)
```

**Lifecycle:**

1. The user changes a task.
2. If the server cannot be reached, the browser queues the change with the values the user saw, and updates the board immediately.
3. A task created offline carries a client-generated `clientId`, so sending it twice returns the same task instead of a duplicate.
4. When the connection returns, the browser replays the queue in order, reading each task before changing it.
5. Fields nobody else changed are sent with the task's current version number.
6. A field changed on both sides is left as the server has it and reported to the user.

This avoids duplicate creates and stops unrelated field changes from overwriting one another.

## Security & Multi-Tenancy

Security is enforced across the application rather than being limited to the user interface.

### Authentication and Session Lifecycle

- Password hashing with Argon2id.
- Short-lived JWT access tokens.
- HTTP-only rotating refresh tokens.
- Refresh-token reuse detection.
- Token-family revocation.

### Two-Factor Authentication

- RFC 6238-compatible TOTP support.
- Recovery codes.

### Authorization Enforcement

- Workspace-scoped data access.
- Membership and role verification.
- Project-level access checks.
- Resource authorization in service-layer operations.
- WebSocket room authorization.
- Search access restrictions.
- File access restrictions.

### Transport and Browser Hardening

- Strict Content Security Policy.
- `X-Frame-Options: DENY`.
- `X-Content-Type-Options: nosniff`.
- CORS allowlisting.
- Request rate limiting.
- HTTPS-enabled production profile.

## Technology Stack

| Layer | Technologies |
|---|---|
| Language | TypeScript, JavaScript |
| Frontend | React 18, Vite |
| Styling | Tailwind CSS |
| Server State | TanStack Query |
| Rich-Text Editor | TipTap |
| Collaboration | Yjs, `y-indexeddb`, `y-websocket` |
| Browser Persistence | IndexedDB |
| Offline Support | Service Workers |
| Backend | Node.js 22, Express |
| Validation | Zod |
| Real-Time Communication | WebSockets (`ws`) |
| Database | MongoDB Replica Set |
| Cache and Messaging | Redis |
| File Storage | Local Disk, S3-Compatible Storage, MongoDB |
| Reverse Proxy | nginx |
| TLS | Caddy |
| Containers | Docker, Docker Compose |
| Monorepo | npm Workspaces |
| Unit and Integration Testing | Vitest |
| End-to-End Testing | Playwright |

## Repository Structure

SyncLayer is maintained as an npm workspaces monorepo.

```text
SyncLayer/
├── api/                      # Vercel function entry
├── apps/
│   ├── api/                  # Node.js API, WebSocket gateway & worker
│   └── web/                  # React SPA, TipTap/Yjs, IndexedDB & service worker
│
├── packages/
│   └── shared/               # Shared types, Zod schemas & RBAC definitions
│
├── infrastructure/
│   └── docker/               # Dockerfiles, nginx configs & Caddy proxy
│
├── scripts/                  # Environment, backup, restore & operations
│
├── docs/
│   ├── 01-PRODUCT/
│   ├── 15-OPERATIONS/
│   ├── 17-FINAL-REPORTS/
│   └── images/
│
├── docker-compose.yml        # Local full-stack orchestration
├── docker-compose.prod.yml   # Production HTTPS/TLS profile
├── docker-compose.s3.yml     # S3-compatible storage profile
├── docker-compose.test.yml   # Test environment
├── vercel.json               # Vercel deployment
│
├── START-SyncLayer.bat       # Windows + WSL2 launcher
├── package.json
├── package-lock.json
├── tsconfig.base.json
├── CHANGELOG.md
├── KNOWN_LIMITATIONS.md
└── README.md
```

## Quick Start

Docker Compose is the recommended way to run the complete application stack.

### Prerequisites

| Requirement | Version |
|---|---|
| Node.js | 22.x |
| npm | 10+ |
| Docker Engine | 24+ recommended |
| Docker Compose | V2 |

For the full containerized stack, Docker Engine and Docker Compose V2 are required.

### Option 1: Docker Compose (Recommended)

Clone the repository:

```bash
git clone https://github.com/TheOneAbovELL/SyncLayer.git
cd SyncLayer
```

Generate the environment configuration:

```bash
node scripts/make-env.mjs
```

#### Windows (Docker Engine in WSL2)

```powershell
node scripts\make-env.mjs
.\START-SyncLayer.bat
```

The launcher builds and starts the containers, waits for health checks, and opens:

```text
http://localhost:18080
```

#### Linux / macOS / Other Docker Hosts

```bash
node scripts/make-env.mjs
docker compose up -d --build --wait
```

Check service status:

```bash
docker compose ps
```

Follow service logs:

```bash
docker compose logs -f
```

Open **[http://localhost:18080](http://localhost:18080)**, register an account, and select **Explore a sample workspace** to load sample projects, documents, and tasks.

### Option 2: Local Development Without Docker

For local development with Node.js 22:

```bash
npm install
```

Start the API in one terminal:

```bash
npm run dev:api
```

Start the frontend in another terminal:

```bash
npm run dev:web
```

The local development setup automatically provisions an ephemeral in-memory MongoDB replica set.

> **Note:** The in-memory database is intended for local development and evaluation. Its data is temporary; use the Docker Compose setup when persistent data is required.

### Production Deployment (HTTPS)

For production-oriented deployment, use the HTTPS/TLS Compose profile:

```bash
docker compose \
  -f docker-compose.yml \
  -f docker-compose.prod.yml \
  up -d --build --wait
```

Configure the domain and required environment variables before starting the production profile. Caddy handles TLS certificate management when the domain and server configuration are correctly set up.

See the [Deployment Guide](docs/15-OPERATIONS/DEPLOYMENT-GUIDE.md) for the complete procedure.

## Environment Configuration

Generate the initial `.env` file:

```bash
node scripts/make-env.mjs
```

The generator creates environment configuration with randomly generated secrets.

Depending on the selected deployment profile, configuration covers:

| Category | Purpose |
|---|---|
| Application | Public URL and allowed origins |
| Authentication | Token and session secrets |
| Database | MongoDB connection |
| Cache and messaging | Redis connection |
| Email | SMTP host, port, credentials, and sender |
| File storage | Local, S3-compatible or database storage |
| Deployment | Domain, HTTPS, and production settings |

**Security guidance:**

- Do not commit `.env` files or credentials.
- Use unique, strong secrets for each environment.
- Do not expose server secrets in frontend configuration.
- Restrict CORS to trusted origins.
- Keep database and Redis services off public interfaces.
- Use HTTPS for production deployments.
- Store production secrets using an appropriate secret-management solution.

Refer to the deployment documentation for the exact variables required by each profile.

## Testing & Verification

SyncLayer includes static checks, automated tests, production builds, and browser-level end-to-end tests.

### Run the Checks

Type checking:

```bash
npm run typecheck
```

Linting:

```bash
npm run lint
```

Unit and integration tests:

```bash
npm test
```

Production build:

```bash
npm run build
```

End-to-end tests:

```bash
npm run e2e -w @synclayer/web
```

On PowerShell, the checks can also be run sequentially:

```powershell
npm run typecheck
npm run lint
npm test
npm run build
npm run e2e -w @synclayer/web
```

### What the Test Suite Covers

The documented verification suite includes checks for:

- TypeScript and static analysis.
- API and web application behavior.
- Authentication and authorization flows.
- Offline transitions.
- Two-user collaborative document synchronization.
- Structured-data conflict resolution.
- Production build output.
- Browser-level application behavior.
- Docker smoke tests.
- HTTPS profile behavior.
- Backup and restoration workflows.

For exact test counts, benchmark methodology, measured results, and verification boundaries, consult the [Final Engineering Delivery Report](docs/17-FINAL-REPORTS/FINAL-ENGINEERING-DELIVERY-REPORT.md).

> **Verification note:** Test results are environment- and version-specific. Passing local or automated tests should not be interpreted as proof of production-scale reliability or a guarantee under every deployment condition.

## Operations & Deployment

The repository includes operational configuration and documentation for running and maintaining SyncLayer.

### Docker Compose Profiles

| File | Purpose |
|---|---|
| `docker-compose.yml` | Local full-stack application |
| `docker-compose.prod.yml` | Production-oriented HTTPS/TLS configuration |
| `docker-compose.s3.yml` | S3-compatible storage configuration |
| `docker-compose.test.yml` | Test environment |

### Operational Capabilities

- Container health checks.
- Persistent database and storage volumes.
- Background worker processing.
- Backup and restore scripts.
- nginx reverse proxy.
- Caddy-based TLS configuration.
- Configurable local or S3-compatible file storage.

### Backup and Restore

The repository provides operational scripts for database backup and restoration.

Before running either operation, review the [Operational Handover](docs/17-FINAL-REPORTS/FINAL-HANDOVER.md) for the correct procedure and environment-specific requirements.

## Known Limitations & Verification Boundaries

SyncLayer's engineering documentation records both verified behavior and areas that have not yet been validated.

A local test environment is not equivalent to a public production deployment. In particular, claims about production-scale availability, multi-instance behavior, and external infrastructure integrations should be evaluated against the documented verification scope.

Review [`KNOWN_LIMITATIONS.md`](KNOWN_LIMITATIONS.md) for the current list of constraints and the [Final Engineering Delivery Report](docs/17-FINAL-REPORTS/FINAL-ENGINEERING-DELIVERY-REPORT.md) for the verification matrix.

This distinction is intentional: the project documents what has been tested rather than presenting unverified deployment scenarios as proven guarantees.

## Documentation

The repository includes detailed documentation covering product scope, architecture, deployment, operations, and engineering verification.

| Document | Description |
|---|---|
| **[Master Guide (PDF)](docs/17-FINAL-REPORTS/SyncLayer_v1.1.0_Master_Guide.pdf)** | Product walkthrough, architecture, design decisions, code tour, demo script, and interview preparation |
| **[Operational Handover](docs/17-FINAL-REPORTS/FINAL-HANDOVER.md)** | Starting, stopping, monitoring, backing up, and restoring the application |
| **[Deployment Guide](docs/15-OPERATIONS/DEPLOYMENT-GUIDE.md)** | HTTPS setup, environment configuration, and S3 storage integration |
| **[Vercel Deployment](docs/15-OPERATIONS/VERCEL-DEPLOYMENT.md)** | Deploying to Vercel with MongoDB Atlas, Redis and SMTP |
| **[V1.1 Product Analysis](docs/01-PRODUCT/V1.1-PRODUCT-ANALYSIS.md)** | Product scope, implementation decisions, and deferred functionality |
| **[Final Engineering Delivery Report](docs/17-FINAL-REPORTS/FINAL-ENGINEERING-DELIVERY-REPORT.md)** | Test evidence, performance measurements, verification matrix, and residual constraints |
| **[Known Limitations](KNOWN_LIMITATIONS.md)** | Current documented limitations |
| **[Changelog](CHANGELOG.md)** | Project change history |

## Contributing

Contributions, bug reports, and technical suggestions are welcome.

Before proposing a change:

1. Review the existing product and engineering documentation.
2. Understand the affected application area and its dependencies.
3. Follow the existing TypeScript and repository conventions.
4. Run the relevant checks and tests.
5. Include appropriate tests for behavior changes.
6. Update documentation when a change affects setup, architecture, or user-facing behavior.

For bugs and feature proposals, open an issue in the [GitHub repository](https://github.com/TheOneAbovELL/SyncLayer).

---

<div align="center">

### SyncLayer

**Reliable collaboration, regardless of connectivity.**

Offline-first by design. Real-time by nature. Conflict-aware by default.

[GitHub Repository](https://github.com/TheOneAbovELL/SyncLayer)

</div>
