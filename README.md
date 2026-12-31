# FIXMYSTAY

FIXMYSTAY is a hotel booking platform foundation with three role-separated portals:

- Customer-facing public website (browse without login; account required at booking)
- Hotel partner portal
- Restricted admin portal

## Stack
- Next.js App Router + TypeScript
- React
- CSS design system
- Planned backend: Supabase PostgreSQL, Auth, Storage and Realtime

## Current status
This repository contains the initial responsive website shell and visual portal entry points. Login forms are UI placeholders and do not authenticate users yet. Hotel cards are illustrative previews, not real partner listings, live prices or available rooms.

## Next implementation milestones
1. Create a dedicated Supabase project in the selected organization.
2. Add schema and Row Level Security for profiles, roles, hotels, room categories, physical rooms, rate plans and bookings.
3. Implement secure username/password partner and admin authentication with server-side role checks.
4. Implement customer booking authentication at checkout.
5. Add inventory holds and transactional prevention of overlapping room reservations.
6. Connect real hotel onboarding, verified room photos and availability.
7. Add payment gateway only after merchant onboarding and compliance setup.

Never commit service-role keys or other secrets. Configure environment variables in the deployment platform.
