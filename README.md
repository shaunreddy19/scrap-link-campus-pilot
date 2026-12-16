# SCRAP-LINK — Campus Waste Recovery Pilot (Guwahati, Assam)

SCRAP-LINK is a full-stack campus waste management and material recovery web application built for a college campus pilot in **Guwahati, Assam** (Guwahati Institute of Technology).

It coordinates the full workflow end to end:
**Hostel Pickup Request → Operator Assignment → Collector Pickup & Weighing → MRF Sorting & AI-Assisted Batching → Rule-Based Buyer Matching → Atomic Single-Buyer Reservation → Dual-Confirmed Handover → Transaction & Pilot Ledger**

## Tech Stack
- **Frontend & API**: Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, Lucide Icons
- **Validation**: Zod with field-level error responses
- **Database**: PostgreSQL — runs **out of the box locally** using embedded PostgreSQL (`@electric-sql/pglite` persisted to `./.data/pglite`) with zero external setup, and connects seamlessly to **Supabase / external PostgreSQL** when `DATABASE_URL` is configured.
- **Migrations & RLS**: Full PostgreSQL schema (`supabase/migrations/001_schema.sql`), Supabase Row-Level Security policies (`supabase/migrations/002_rls_policies.sql`), and Guwahati pilot seed data (`supabase/seed.sql`).
- **Auth & RBAC**: Server-side role verification from `campus_memberships` with HTTP-only signed session cookies locally and optional Supabase Auth Bearer JWT support.

## Quick Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. (Optional) Copy environment template:
   ```bash
   cp .env.example .env.local
   ```
   > By default, `NEXT_PUBLIC_DEMO_MODE=true` and embedded PostgreSQL (PGlite) automatically runs migrations and seeds the Guwahati campus on first request—no Docker or external database needed.
3. Start the development server:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).
4. Run the automated end-to-end API verification suite (while the server is running):
   ```bash
   npm run verify
   ```

## Seeded Demo Accounts (Guwahati Pilot)
Password for manual sign-in on all seeded demo accounts: **`scraplink2026`** (or use one-click Demo Role Shortcuts on `/` when `NEXT_PUBLIC_DEMO_MODE=true`).

| Role | Name | Email | Scope / Organization |
|---|---|---|---|
| **Campus Requester** | Ananya Sharma | `hostel.requester@git-guwahati.edu.in` | Brahmaputra Hostel (Block A) |
| **Campus Operator** | Rajesh Borah | `ops.admin@git-guwahati.edu.in` | Campus Sustainability Office |
| **Waste Collector 1** | Bikram Das | `collector.bikram@git-guwahati.edu.in` | Fleet E-Cart 01 |
| **Waste Collector 2** | Ravi Kalita | `collector.ravi@git-guwahati.edu.in` | Fleet E-Cart 02 |
| **Sorting Staff** | Meera Gogoi | `sorter.meera@git-guwahati.edu.in` | North Campus MRF |
| **Buyer 1 (PET + Cardboard)** | Pranab Saikia | `buyer.assamplastic@scraplink.in` | Assam PolyCycle Pvt Ltd (Guwahati Metro) |
| **Buyer 2 (PET + Metal)** | Dipankar Hazarika | `buyer.brahmaputrarecyclers@scraplink.in` | Brahmaputra Green Recyclers (Guwahati Metro) |
| **Buyer 3 (Electronics)** | Niharika Baruah | `buyer.neewaste@scraplink.in` | Northeast E-Waste & Refurbishers (Guwahati Metro) |

## End-to-End Demo Walkthrough
1. **Request a Hostel Pickup**: Sign in as **Ananya Sharma (Requester)** → click **Request Pickup** → choose **Brahmaputra Hostel (Block A)**, **PET**, **20 kg** → submit and inspect the live status timeline.
2. **Assign Collector**: Switch to **Rajesh Borah (Operator)** → open **Unassigned Pickups** → assign **Bikram Das** → explore the **Map, GPS & Smart Bins** tab (see the seeded 86% alert on `BIN-BRH-01`, stale sensor on `BIN-MRF-01`, and simulate a fill reading or GPS route step).
3. **Collect 20 kg (Mobile View)**: Switch to **Bikram Das (Collector)** → tap **Start Trip** → tap **Mark Collected**, enter **20 kg**, and confirm. Check recorded earnings in the Earnings tab.
4. **Sort into Batches**: Switch to **Meera Gogoi (Sorting Staff)** → open the collected 20 kg PET load → review the **Simulated AI Suggestion** and click **Confirm Category (PET)** → create a **15 kg PET** batch (and optionally 3 kg cardboard + 2 kg reject). Try the **Electronics Assessment** tab with `Dell Latitude 5420` (indicative range) and an unknown model (`estimate unavailable`).
5. **Reserve as Buyer**: Switch to **Pranab Saikia (Assam PolyCycle)** → review the matched PET offer and its **Why You Qualified** criteria → click **Accept & Reserve**. (Switching to **Dipankar Hazarika** shows the competing offer is now **Closed**.)
6. **Dual Handover Confirmation & Transaction**: Open the handover screen as **Pranab Saikia (Buyer)** and click **Confirm Handover**, then switch to **Rajesh Borah (Operator)** → **Handovers & Settlements** → open the same handover and click **Confirm Handover**. The final **Transaction** and **Recovery Credits** ledger entries are created automatically, and the operator can record offline payment settlement.

## API Documentation
See [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md) and [`src/lib/contracts.ts`](src/lib/contracts.ts).
