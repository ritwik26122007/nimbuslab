# NimbusLab — Mini IaaS Console

## 1. Project Overview

- **Project name:** NimbusLab (Mini IaaS Console)
- **Name & Roll number:** Ritwik Mishra · 2026B01030017
- **Problem chosen:** Problem 1 · NimbusLab (Fundamental Cloud Computing — 25VA302)
- **Summary (≤ 15 words):** Simulated multi-tenant IaaS console managing VM placement, lifecycle, live migration, elasticity, and event-log billing.

---

## 2. System Parameters

All Page 1 parameters are stored in **one single config file**: [`server/config.js`](server/config.js).

| Parameter | Value | Config Key in `server/config.js` |
|---|---|---|
| Physical hosts | `4` | `SYSTEM_CONFIG.PHYSICAL_HOSTS` |
| Each host | `16` physical cores, `32` GB RAM | `SYSTEM_CONFIG.HOST_PHYSICAL_CORES`, `HOST_RAM_GB` |
| CPU overcommit | `1.5` (`24` vCPU/host). RAM never overcommitted (`32` GB/host) | `SYSTEM_CONFIG.CPU_OVERCOMMIT_RATIO`, `RAM_OVERCOMMIT_RATIO` |
| Default placement | `best-fit` (admin can switch to `first-fit`) | `SYSTEM_CONFIG.DEFAULT_PLACEMENT_POLICY` |
| Billing rate | `₹3` per vCPU-hour and `₹0.50` per GB-hour of RAM | `SYSTEM_CONFIG.BILLING` |
| OS image catalogue | 6 images (`ubuntu-22.04`, `python-lab`, `debian-12`, `alpine-3.20`, `fedora-40`, `rocky-9`) | `SYSTEM_CONFIG.OS_IMAGES` |

---

## 3. Technical Architecture

![NimbusLab Architecture Diagram](docs/architecture.svg)

*(A PNG export can also be generated at `docs/architecture.png` for the submission form.)*

| Layer | Technology & Where It Runs | Service Model | Why This Model Fits |
|---|---|---|---|
| **Frontend (UI)** | React 19 + Vite + Tailwind CSS v4 on **Vercel Hobby** | **PaaS** (with managed Edge CDN) | Zero server management; automatic Git deploys, HTTPS, and global caching for static SPA bundles. |
| **Backend (API)** | Node.js + Express REST API as a **Vercel Serverless Function** (`api/index.js`) | **PaaS / Serverless** (stateless function) | Runs our placement, migration, consolidation, auto-scaling, and billing API without managing an OS, VM, or sleeping container. Stateless: holds nothing in RAM or local disk. |
| **Database** | Serverless PostgreSQL on **Neon Free** (or Supabase Free) | **PaaS / DBaaS** | Durable cloud persistence with ACID transactions (`SELECT ... FOR UPDATE`) for `hosts`, `tenants`, `vms`, `vm_events`, `autoscaling_groups`, and `utilization_snapshots`. Survives restarts and redeploys. |
| **Optional AI Bonus** | Hugging Face Inference API (`HF_API_TOKEN`) + rule-based fallback | **SaaS** (API-consumed model) | Consumes a hosted, card-free model over REST for plain-English VM sizing without provisioning GPUs. |
| **Source & CI/CD** | **GitHub** (public repository) | **SaaS** | Version control, commit history proof, and automatic build/deploy webhooks to Vercel. |
| **Object Storage** | Not needed | — | All data is structured relational data; no media/file uploads required. |

**Deployment model:** Public cloud across free-tier PaaS/SaaS providers.  
**Simulated IaaS concepts demonstrated:** Virtualization & overcommit, resource pooling, multi-tenancy (JWT tenant isolation), on-demand self-service, measured service (event-log-only billing), live migration, server consolidation (bin-packing + energy estimate), and elasticity (auto-scaling groups).

---

## 4. Proof of Zero Cost

| Service | Plan Used | Free Quota | Card Entered? |
|---|---|---|---|
| **Vercel** | Hobby (Frontend CDN + Serverless API) | ~100 GB bandwidth, 100 GB-hrs functions, 100k invocations / month | No |
| **Neon Postgres** | Free (via Vercel Marketplace) | 1 GB storage, 100 compute-hours, no expiry | No |
| **GitHub** | Free (public repo) | Unlimited public repos & commits | No |
| **Hugging Face** *(optional AI)* | Free Inference Token | Card-free rate-limited API | No |

> **Confirmation:** No credit or debit card was entered on any platform, and no paid or pay-as-you-go plan or trial was started.

---

## 5. Scaling to 800 Users

If all **800 students** open and use NimbusLab simultaneously:

1. **What fails first:**
   - **Serverless cold starts & function concurrency:** Vercel scales Node.js serverless instances automatically on bursts, though cold starts (plus Neon scale-to-zero wake-up after 5 min idle) add latency on the first wave of requests.
   - **PostgreSQL connection limit:** Neon Free pools connections, but direct connections spike under 800 concurrent writes (`POST /api/vms`).
   - **Placement lock contention:** Atomic transactions (`SELECT * FROM hosts ... FOR UPDATE`) serialize VM placements cleanly (preventing double-allocation!), but queue up under heavy burst traffic.
2. **How elasticity would handle it:**
   - **Frontend:** Already elastic — Vercel's global CDN serves static assets to 800+ users effortlessly with zero origin load.
   - **Backend (horizontal scaling):** Because the Express API is **100% stateless** (JWT auth, all state in Postgres), we can run multiple auto-scaled instances or serverless functions behind a load balancer when CPU > 70%.
   - **Database pooling & indexing:** Enable **Neon/PgBouncer transaction pooling**, cache read-heavy endpoints (`GET /api/config`, `GET /api/hosts/heatmap`) briefly in Redis/edge cache, and index foreign keys (already added in `server/db.js`: `idx_vms_tenant_id`, `idx_vms_host_id`, `idx_vm_events_vm_id`, `idx_snapshots_host_time`).
   - **Queueing bursty writes:** Move expensive or non-interactive tasks (utilization snapshots, AI sizing calls) to an asynchronous queue so VM lifecycle requests stay fast.

---

## 6. Setup and API

### Local Setup

```bash
# 1. Install dependencies
npm run install:all

# 2. Configure environment variables (copy .env.example → server/.env)
cp .env.example server/.env
# Fill in DATABASE_URL (Neon/Supabase Postgres), JWT_SECRET, ROLL_NO
# Note: in local dev without DATABASE_URL, the server automatically uses embedded PGlite Postgres.
# In production (NODE_ENV=production), DATABASE_URL is strictly required.

# 3. Start backend API (http://localhost:4000)
npm run dev:server

# 4. Start frontend console (http://localhost:5173) in a second terminal
npm run dev:client
```

### Environment Variables (`.env.example` names only)

- **Backend:** `DATABASE_URL`, `JWT_SECRET`, `NODE_ENV`, `PORT`, `CORS_ORIGIN`, `ROLL_NO`, `PROBLEM_NUMBER`, `GIT_COMMIT`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `HF_API_TOKEN`, `HF_MODEL`
- **Frontend:** `VITE_API_URL`

### Evaluator Demo Logins

| Role | Email | Password | Access |
|---|---|---|---|
| **Admin** | `admin@nimbuslab.edu` | `Admin@123` | Full cluster, live migrate, placement toggle, consolidation, all bills |
| **Tenant** | `cse-lab@nimbuslab.edu` | `Tenant@123` | Isolated view of CSE Lab 1 VMs & bill |
| **Tenant** | `aiml-group@nimbuslab.edu` | `Tenant@123` | Isolated view of AIML Project Group VMs & bill |
| **Tenant** | `ds-club@nimbuslab.edu` | `Tenant@123` | Isolated view of Data Science Club VMs & bill |

*(Passwords are hashed with bcrypt in the database; no plaintext secrets are hardcoded in production.)*

### REST API Reference

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/health` | Public | Mandatory health check: `{ roll_no, problem: 1, commit, status, db }` |
| `POST` | `/api/auth/login` | Public | Sign in and obtain a signed JWT |
| `POST` | `/api/auth/register` | Public | Self-service tenant signup |
| `GET` | `/api/auth/me` | JWT | Current authenticated user profile |
| `GET` | `/api/config` | JWT | System parameters, OS catalogue, active placement policy |
| `PATCH` | `/api/settings/placement` | Admin | Switch placement policy (`best-fit` / `first-fit`) |
| `GET` | `/api/hosts` | JWT | All hosts: physical capacity, virtual capacity after overcommit, live used & free |
| `PATCH` | `/api/hosts/:id/power` | Admin | Power an empty host `online` or `powered_off` |
| `POST` | `/api/hosts/consolidate` | Admin | **Bonus:** Bin-pack VMs onto fewest hosts, power off empty hosts, report energy saved |
| `GET` | `/api/hosts/heatmap` | JWT | **Bonus:** Time-series CPU & RAM utilization snapshots per host |
| `GET` | `/api/vms` | JWT | List VMs (tenant-isolated; admin sees all) |
| `GET` | `/api/vms/:id` | JWT | Single VM details + event audit history |
| `POST` | `/api/vms` | JWT | Create & place VM by active policy; returns `409` with exact rejection reason if full |
| `PATCH` | `/api/vms/:id` | JWT / Admin | Lifecycle & live migration: `{ action: "start" | "stop" | "terminate" | "migrate", target_host_id? }` |
| `GET` | `/api/tenants` | JWT | List tenants (admin sees all; tenant sees self) |
| `GET` | `/api/tenants/:id/bill` | JWT / Admin | Event-log-only bill summing every `STARTED → STOPPED/TERMINATED` period |
| `GET` | `/api/events` | JWT | Immutable event log (filterable by `?type=MIGRATED`, etc.) |
| `GET` | `/api/autoscaling` | JWT | **Bonus:** List auto-scaling groups |
| `POST` | `/api/autoscaling` | JWT | **Bonus:** Create an auto-scaling group |
| `PATCH` | `/api/autoscaling/:id` | JWT | **Bonus:** Update threshold / max VMs / enabled state |
| `POST` | `/api/autoscaling/:id/simulate` | JWT | **Bonus:** Simulate CPU load; auto-launches a VM from template when threshold crossed |
| `DELETE` | `/api/autoscaling/:id` | JWT | **Bonus:** Delete an auto-scaling group |
| `POST` | `/api/ai/recommend` | JWT | **Optional AI Bonus:** Plain-English prompt → recommended VM size & OS image |

---

## 7. Important Links

- **Live Frontend Demo:** https://nimbuslab-liard.vercel.app
- **Backend `/health` Endpoint:** https://nimbuslab-liard.vercel.app/health
- **Public GitHub Repository:** https://github.com/ritwik26122007/nimbuslab
- **Demo Video (2–3 min, unlisted):** `<ADD_YOUTUBE_OR_DRIVE_URL>`

---

## 8. Declaration

I declare that this submission is my own individual work completed within the 48-hour hackathon window, and I can explain every file and make live changes during the viva.

- **AI tools used and what for:** Built with assistance from an AI coding assistant (Antigravity) for scaffolding, UI component layout, and reviewing edge cases; all architecture decisions, system parameters, placement logic, and deployment verification were reviewed and understood individually.
