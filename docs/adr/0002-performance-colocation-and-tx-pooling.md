# ADR-0002: Compute-DB Region Co-location, Pooled Connections & Shared RLS Transactions

**Status:** Accepted  
**Date:** 2026-12-04  
**Related:** [ADR-0001](./0001-platform-foundation.md), [DESIGN.md](../../DESIGN.md)

---

## Decision

1. **Keep the Bounded-Context Modular Monolith** — do **not** split CFLabs OS into microservices for performance.
2. **Co-locate Vercel Serverless Functions in Singapore (`sin1`)** via `vercel.json` (`"regions": ["sin1"]`) to match Neon PostgreSQL in AWS Singapore (`ap-southeast-1`).
3. **Use Neon's PgBouncer `-pooler` endpoint** for runtime `DATABASE_URL` with `@vercel/functions` (`attachDatabasePool(pool)`), while keeping `DATABASE_MIGRATOR_URL` on the **direct** Neon endpoint for schema migrations, seeds, and `pg-boss`.
4. **Collapse RLS transaction overhead & module waterfalls:**
   - Execute `BEGIN; SELECT set_config('app.current_lab_id', '<uuid>', true);` in a single simple-protocol round-trip (strictly after `UUID_REGEX` validation) in `src/db/client.ts`.
   - Share transactions across modular-monolith calls via `runInLabTx(pool, scope, fn, existingTx?)` to eliminate double-TX mutations (`inbox`, `leads`), dual-connection page loads (`marketing`), and 25–40 RTT sequential waterfalls in `handleInboundEnquiry` (now structured as Pre-LLM TX → External Gemini Call → Post-LLM TX).
5. **Keep per-request DB session verification** (no stale multi-instance auth cache, costing ~2–3 ms inside `sin1`) while caching the rarely-changing operator `labs` list for 60s (invalidated on `provisionLab`).
6. **Stream & paginate heavy views:** `<Suspense>` boundaries on `/analytics` and `/audit`, 30-row initial pagination on `/audit`, removal of redundant `router.push()` + `router.refresh()` double fetches, single-pass `useMemo` filtering in `CustomersClient`, and in-memory thread caching in `InboxClient`.

---

## Context (Measured Root Cause Proof)

Users in India reported severe lag across every page navigation (~1.4–2.7 s per click; ~4.3 s on login) and questioned whether the Modular Monolith architecture was to blame.

Read-only runtime measurements proved the monolith was **not** bloated:
- Vercel serverless bundle size: **1.9 MB** per route (limit 250 MB).
- Shared First Load client JS: **103 kB** (~140 KB gzipped total).
- Database size: **295 rows total** across all 15 tables.
- Direct warm `SELECT 1` (India → Neon Singapore): **56–64 ms**.

Instead, **>95% of lag** came from two compounding factors:
1. **30,000 km Region Triangle:** Without `vercel.json`, Vercel defaulted all functions to **Washington, D.C. (`iad1`)**, creating `India (bom1) → US East (iad1, ~240 ms) → Neon Singapore (ap-southeast-1, ~240 ms per SQL RTT)`.
2. **DB Round-Trip Multipliers & Unpooled Direct Connections:**
   - Every `withLabTransaction()` added 3 extra sequential RTTs (`BEGIN`, `set_config`, `COMMIT`), making a single query take 4 RTTs (**231.6 ms** locally vs **60.9 ms** for `SELECT 1`; **~1,423 ms** on `iad1`).
   - Direct non-pooled connections incurred **1,227 ms+** cold TCP/TLS/SCRAM handshakes.
   - `handleInboundEnquiry()` chained 6–10+ separate `withLabTransaction()` calls (**25–40+ sequential DB RTTs**) per Simulator/WhatsApp message.

Splitting into microservices would have **worsened** latency by adding inter-service HTTP hops on top of the same cross-ocean DB RTTs.

---

## Verification & Live Before/After Results

### Security & Correctness (Against Neon `-pooler`)
- `npm run typecheck`: 0 errors.
- `npm test`: **11/11 test files, 43/43 tests passed** on real Neon `-pooler`, including `src/db/firewall-rls.test.ts` verifying PostgreSQL `42501` Pricing Firewall denial and strict Cross-Lab RLS read/write isolation (`is_local = true` clears cleanly on commit under PgBouncer transaction pooling).
- `npm run build` & `vercel --prod` (`dpl_2QcHZcTUy5NA2Qwb4iFMrimQi5zQ`): `vercel inspect` confirmed all Lambdas run in `[sin1]`.

### Live Production Latency (`https://cflabs-os.vercel.app`, measured from India `bom1`)

| Route | Before (`bom1::iad1`) | After (`bom1::sin1`) | Improvement |
|---|---:|---:|---:|
| `/audit` | 1,767 ms (127.8 KB) | **151 ms** (40.4 KB) | **11.7× faster** |
| `/leads` | 1,793 ms | **179 ms** | **10.0× faster** |
| `/sync` | 1,398 ms | **151 ms** | **9.3× faster** |
| `/knowledge-base` | 1,373 ms | **149 ms** | **9.2× faster** |
| `/marketing` (Pass 1 / Warm) | 2,702 ms / 1,425 ms | **411 ms / 167 ms** | **8.5× faster** |
| `/settings` | 1,447 ms | **184 ms** | **7.9× faster** |
| `/customers` (Warm) | 1,662 ms | **226 ms** | **7.4× faster** |
| `/analytics` (Pass 1 / Warm) | 1,390 ms / 1,423 ms | **198 ms / 227 ms** | **~7× faster** |
| `/inbox` (Warm) | 1,710 ms | **378 ms** | **4.5× faster** |
| `/simulator` (with DB personas) | 575 ms (0 DB) | **142 ms** (with DB) | **4.0× faster** |
| `POST /api/auth/login` | 4,279 ms | **1,373 ms** | **3.1× faster** |

---

## Guardrails for Future Contributors

- **Never remove `"regions": ["sin1"]`** from `vercel.json` unless the primary Neon database is migrated to a different region (keep compute and DB co-located).
- **Never point `DATABASE_MIGRATOR_URL` or `pg-boss` to `-pooler`** — keep migrations and worker queue locks on the direct endpoint, and runtime web/API queries on `-pooler`.
- **Never hold a `withLabTransaction()` open across external LLM or webhook HTTP calls** — always split into Pre-External TX → External Call → Post-External TX.
