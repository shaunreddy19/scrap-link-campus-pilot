# SCRAP-LINK API Contract

Shared TypeScript definitions live in [`src/lib/contracts.ts`](../src/lib/contracts.ts).

## Conventions
- **Money**: Integer paise (`1 INR = 100 paise`).
- **Weights**: Kilograms (`NUMERIC(10,3)` in PostgreSQL).
- **Timestamps**: Stored in UTC (`TIMESTAMPTZ`), formatted in India Standard Time (`Asia/Kolkata`) on the frontend.
- **Auth**: HTTP-only signed session cookie (`scraplink_session`) or Supabase Auth `Authorization: Bearer <jwt>` when Supabase env vars are configured. Roles are always derived server-side from `campus_memberships`.
- **Error Shape**:
  ```json
  {
    "error": "Human-readable error message",
    "code": "VALIDATION_ERROR | UNAUTHORIZED | FORBIDDEN | NOT_FOUND | CONFLICT | INVALID_TRANSITION | INTERNAL_ERROR",
    "fieldErrors": { "netWeightKg": "Exceeds remaining unsorted weight." }
  }
  ```

---

## Endpoints

### Authentication & Session
| Method | Route | Roles | Used By | Description |
|---|---|---|---|---|
| `GET` | `/api/auth/me` | Public | All screens | Returns signed-in `user`, `demoMode`, and `demoAccounts` (only when `NEXT_PUBLIC_DEMO_MODE=true`). |
| `POST` | `/api/auth/login` | Public | `/` | Sign in with `{ email, password }` or `{ demoUserId }` (demo mode only). Sets HTTP-only cookie. |
| `POST` | `/api/auth/logout` | Any | AppShell | Clears session cookie. |

### Campus Metadata
| Method | Route | Roles | Used By | Description |
|---|---|---|---|---|
| `GET` | `/api/campus/locations` | All authenticated | `/requester`, `/operator` | Lists campus hostels, canteen, and MRF locations. |
| `POST` | `/api/campus/locations` | `operator` | `/operator` | Creates a new campus location. |
| `GET` | `/api/campus/collectors` | `operator` | `/operator` | Lists campus collectors and their active job counts. |

### Pickups & Assignments
| Method | Route | Roles | Used By | Description |
|---|---|---|---|---|
| `GET` | `/api/pickups` | `requester`, `operator`, `collector`, `sorting_staff` | All campus portals | Role-scoped pickup list. Supports `?status=`, `?locationId=`, `?date=`. Buyers receive `403`. |
| `POST` | `/api/pickups` | `requester`, `operator` | `/requester` | Creates a pickup (`requested`). Validates `estimatedWeightKg > 0`. |
| `GET` | `/api/pickups/[id]` | `requester` (own), `operator`, `collector` (assigned), `sorting_staff` | `/requester/pickups/[id]`, `/sorting` | Full pickup detail with assignment history, status timeline, and batches. |
| `POST` | `/api/pickups/[id]/assign` | `operator` | `/operator` | Atomically assigns or reassigns a collector (at most one active assignment; preserves history). |
| `POST` | `/api/pickups/[id]/start` | `collector` (assigned) | `/collector` | Transitions `assigned → en_route` and records simulated GPS step. |
| `POST` | `/api/pickups/[id]/collect` | `collector` (assigned) | `/collector` | Transitions `assigned/en_route → collected` with `{ collectedWeightKg > 0 }` and logs collector earning. |
| `POST` | `/api/pickups/[id]/fail` | `collector` (assigned) | `/collector` | Transitions `assigned/en_route → failed` with required `{ reason }`. |
| `POST` | `/api/pickups/[id]/cancel` | `requester` (own), `operator` | `/requester` | Cancels a `requested` or `assigned` pickup before collection starts. |
| `POST` | `/api/pickups/[id]/skip` | `requester` (own), `operator` | `/requester` | Skips an upcoming `isScheduled: true` pickup while `requested` or `assigned`. |

### Sorting & Material Batches
| Method | Route | Roles | Used By | Description |
|---|---|---|---|---|
| `GET` | `/api/batches` | `operator`, `sorting_staff` | `/operator`, `/sorting` | Lists campus batches with matched buyer offers and match reasons. |
| `POST` | `/api/batches` | `sorting_staff`, `operator` | `/sorting` | Creates a `sellable` batch or `reject` log. Enforces total weight ≤ `collected_weight_kg` under `FOR UPDATE` row lock. Automatically matches eligible buyers for sellable batches. |
| `PATCH` | `/api/batches/[id]` | `sorting_staff`, `operator` | `/sorting` | Updates unsold (`available`) batch metadata; returns `409` once reserved. |
| `POST` | `/api/batches/[id]/match` | `operator`, `sorting_staff` | `/operator` | Runs rule-based matching for an `available` batch. |
| `POST` | `/api/batches/[id]/release` | `operator` | `/operator` | Releases a `reserved` batch before handover completion with `{ reason }` and rematches eligible buyers. |

### Buyer Profiles & Offers
| Method | Route | Roles | Used By | Description |
|---|---|---|---|---|
| `GET` | `/api/buyers/profile` | `buyer` | `/buyer` | Returns own buyer profile and material requirements. |
| `PUT` | `/api/buyers/profile` | `buyer` | `/buyer` | Updates organization name, service area, and accepted material requirements. |
| `GET` | `/api/offers` | `buyer` (own), `operator` | `/buyer`, `/operator` | Returns privacy-safe offers (omits requester contact details & private notes) with `matchReasons`. |
| `POST` | `/api/offers/[id]/accept` | `buyer` (own) | `/buyer` | Atomically reserves batch in a PostgreSQL transaction, closes competing offers, and creates handover. Returns `409 CONFLICT` if already reserved by another buyer; idempotent for same buyer. |
| `POST` | `/api/offers/[id]/decline` | `buyer` (own) | `/buyer` | Marks a `pending` offer as `declined`. |

### Handovers, Transactions & Ledger
| Method | Route | Roles | Used By | Description |
|---|---|---|---|---|
| `GET` | `/api/handovers` | `operator`, `buyer` (own) | `/operator`, `/buyer` | Lists handovers and linked transactions. |
| `GET` | `/api/handovers/[id]` | `operator`, `buyer` (own) | `/handovers/[id]` | Returns full handover details, confirmation states, and transaction record. |
| `PATCH` | `/api/handovers/[id]` | `operator`, `buyer` (own) | `/handovers/[id]` | Updates `finalWeightKg` or `agreedAmountPaise` before completion; clears prior confirmations so both sides re-confirm. |
| `POST` | `/api/handovers/[id]/confirm` | `operator`, `buyer` (own) | `/handovers/[id]` | Confirms handover. When both sides confirm the same details, atomically creates **exactly one** transaction and ledger entries. Idempotent on repeat calls. |
| `GET` | `/api/transactions` | `operator`, `buyer` (own) | `/operator`, `/buyer` | Lists recorded transactions. |
| `POST` | `/api/transactions/[id]/settle` | `operator` | `/handovers/[id]` | Marks offline payment as `settled` and updates ledger entries. |
| `GET` | `/api/ledger` | All authenticated | `/requester`, `/collector` | Returns user's ledger entries (or campus ledger for operator). |

### Pilot Integrations (Labelled Simulations)
| Method | Route | Roles | Used By | Description |
|---|---|---|---|---|
| `GET` | `/api/smart-bins` | Campus roles | `/operator` | Lists smart bins with `alertActive` (≥ 80%) and `isStale` (≥ 60 min without reading). |
| `POST` | `/api/smart-bins/[id]/reading` | `operator`, `collector` | `/operator` | Records simulated fill reading (0–100%), toggles ≥ 80% alert, clears stale status. |
| `GET` | `/api/tracking` | `operator`, `collector` | `/operator` | Returns latest collector GPS coordinates and simulated Guwahati campus route. |
| `POST` | `/api/tracking/simulate` | `operator`, `collector` | `/operator` | Advances a collector along the simulated campus route. |
| `POST` | `/api/sorting/suggest` | `sorting_staff`, `operator` | `/sorting` | Returns a simulated AI category suggestion (`simulated: true`); never creates a batch automatically. |
| `GET` / `POST` | `/api/electronics/assess` | `sorting_staff`, `operator` | `/sorting` | Returns indicative INR range and recovery route (`reuse`, `refurbishment`, `parts_recovery`, `recycling`) or `"estimate unavailable"`. |
| `GET` | `/api/audit` | `operator` | `/operator` | Returns recent campus audit events. |
