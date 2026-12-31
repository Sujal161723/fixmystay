# FIXMYSTAY

FIXMYSTAY is a hotel booking platform foundation with three role-separated portals:

- Customer-facing public website (browse without login; account required at booking)
- Hotel partner portal
- Restricted admin portal

## Stack
- Next.js 15 App Router + TypeScript
- React 19
- Supabase Auth with cookie-based SSR sessions
- Supabase PostgreSQL and Row Level Security

## Current implementation
- Responsive customer-facing landing page and preview-only hotel cards.
- Supabase browser/server authentication dependencies pinned in `package.json`.
- Cookie-based server client and Next.js 15 `middleware.ts` session refresh.
- Partner and admin email/password login server actions.
- Portal access checks against the caller's own `user_roles` rows.
- Initial partner and admin dashboard shells.

## Configure locally
Create `.env.local` from `.env.example` and fill in the Supabase project URL and publishable key. Never put a service-role or secret key in a `NEXT_PUBLIC_` variable.

Install dependencies and run:
```bash
npm install
npm run dev
```

## Important setup still required
1. Create/invite users through Supabase Auth, then assign approved roles in the Supabase SQL editor. Do not let users self-assign `admin`, `super_admin`, `hotel_owner` or `hotel_staff`.
2. Configure the Supabase Auth Site URL and allowed redirect URLs for local and deployed domains.
3. Create and test a controlled partner onboarding/approval workflow.
4. Implement customer registration and booking-time authentication.
5. Implement server-side inventory holds and transactional prevention of overlapping room reservations.
6. Build partner inventory, room assignment, housekeeping and booking operations.
7. Build admin hotel approvals, city operations, payments, commissions and audit controls.
8. Add payment gateway only after merchant onboarding and compliance setup.

## Customer and partner onboarding\n- Customer email/password registration and sign-in pages.\n- Email confirmation callback supporting Supabase PKCE code and token-hash flows.\n- Partner account registration followed by authenticated hotel application submission.\n- Hotel applications are inserted as `pending_review`; public discovery remains restricted to approved properties.\n- Partner dashboard shows the submitted property and review status.\n- New auth users receive a profile row from a database trigger; profile metadata is never used for authorization.\n\n## Not production-ready yet
- No admin or partner accounts are seeded by this repository.
- The login screens work only after Supabase Auth users and trusted database role rows are configured.
- Dashboard pages are authenticated shells, not working operational dashboards.
- Customer search is still a UI shell; there is no live inventory or booking API.
- Hotel cards are illustrative previews, not real partner listings, prices or availability.
- No payment integration or live deployment is configured.

Never commit service-role keys, passwords, access tokens or other secrets. Configure environment variables in the deployment platform.
