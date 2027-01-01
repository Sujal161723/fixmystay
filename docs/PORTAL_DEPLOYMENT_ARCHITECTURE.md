# FixMyStay portal deployment architecture

## Target topology

- Customer: `fixmystay.in` (temporary Vercel URL before the domain is purchased)
- Admin: `admin.fixmystay.in` (temporary Vercel URL before the domain is purchased)
- Partner: `partner.fixmystay.in` (temporary Vercel URL before the domain is purchased)

## Application and data boundaries

Use one Git monorepo with three independently deployable Next.js applications:
- `apps/customer`
- `apps/admin`
- `apps/partner`

Use shared packages for typed database access, validation, design tokens, and non-privileged UI primitives. Do not share portal layouts or portal authorization decisions.

Keep one Supabase project as the shared system of record. All three applications use the same Auth identity provider and database, but every request must be authorized by server-side role checks and PostgreSQL RLS. Never trust a portal hostname, client-supplied role, or a UI-hidden button as authorization.

## Real-time data flow

- Booking, inventory, cancellation, and payment state are persisted first in PostgreSQL through guarded server actions/RPCs.
- Supabase Realtime broadcasts permitted row changes to subscribed sessions.
- Customer and partner screens refresh only records their user can read under RLS.
- Admin actions write through Super Admin-guarded server actions/RPCs and create audit events.
- Payment status is confirmed only by verified provider webhooks/reconciliation, never by browser redirects.
- Notifications are durable database records; email/SMS delivery is asynchronous and retried independently.

## Session and cookie isolation

Treat the three portal origins as separate security boundaries. Use host-only auth cookies; do not set a broad `.fixmystay.in` cookie domain. Keep admin and partner authorization checks on the server and enforce RLS regardless of the origin. Cross-portal navigation may require a fresh sign-in; do not silently share privileged sessions.

## Deployment sequence

1. Keep the existing single Next.js application stable while extracting shared modules and mapping route/action dependencies.
2. Move customer, admin, and partner routes into separate app entrypoints without changing database contracts.
3. Add a CI matrix that type-checks, tests, and builds each app.
4. Create three Vercel projects from the monorepo with root directories `apps/customer`, `apps/admin`, and `apps/partner`.
5. Configure the same Supabase public URL and publishable key per app, plus only the server secrets each app actually needs.
6. Deploy and verify temporary `.vercel.app` URLs before connecting purchased custom domains.
7. Run role-isolation, cross-portal cookie, realtime visibility, and end-to-end workflow tests before enabling real payment/payout operations.

## Current constraints

The repository currently has a single Next.js app with route groups under `app/account`, `app/admin`, and `app/partner`, plus shared server actions and one middleware. A direct folder move would risk breaking imports, server actions, auth refresh, and existing tests. Extract in stages rather than copying the whole app three times.

Vercel project creation was attempted for the connected team and returned HTTP 403 (permission denied). No deployment or temporary URL should be claimed until project creation succeeds.
