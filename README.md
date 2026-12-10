# Quotexa

**Quotations to conversions. All in one place.**

Multi-tenant B2B SaaS for quotation-driven Indian SMBs: customers, catalogue, pricing, approvals,
quotations, customer portal, follow-ups and payments.

- Architecture and build plan: see the project's architecture document (shared separately).
- Setup and configuration: [docs/SETUP.md](docs/SETUP.md)
- Progress by phase: [docs/PHASES.md](docs/PHASES.md)

## Stack

Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · Radix/shadcn-style components · Lucide ·
Supabase (Postgres 17, Auth, Storage, RLS) · Zod · decimal.js · Resend · Razorpay · Vercel.

## Project layout

```
supabase/migrations   schema, RLS policies and database functions (the security boundary)
supabase/seed.sql     subscription plans (prices are placeholders, edited by super admin)
src/app               routes: (auth), onboarding, (app), invite, auth/confirm
src/server            server-only code: sessions, actions, services, integrations
src/lib               shared types, permissions, validation (Zod), India helpers
src/components        UI primitives and layout
src/features          per-module client components
tests                 unit tests and database security tests
```

## Rules this codebase follows

- Every organization-owned table has `organization_id` and Row Level Security. A migration fails if any public table lacks RLS.
- The browser never computes money or permissions. Server actions validate with Zod, check the permission, then call a service.
- Money is `numeric` in Postgres and decimal strings in TypeScript; never floating point.
- The secret Supabase key is used only in `src/server/db/admin.ts`, in a few audited places.
- Audit logs, approval history and quotation versions are append-only, enforced by database triggers.

## Scripts

`npm run dev` · `npm run build` · `npm run lint` · `npm run typecheck` · `npm test` · `npm run db:test`
