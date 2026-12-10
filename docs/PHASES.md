# Phase log

## Phase 1: Foundation (done)

- Next.js 16 app with TypeScript, Tailwind CSS 4, Inter (self-hosted), Radix/shadcn-style components.
- Design system: Deep Navy `#0B1B3F`, Electric Blue `#2563EB`, white surfaces on Soft Grey `#F4F6FA`; buttons, inputs, selects, cards, badges, alerts, skeletons, empty states, dropdown menus.
- Database: 32 tables for every module in the spec, with UUID keys, timestamps, soft deletion, constraints, indexes and RLS (migrations `20261210000100` to `20261210000700`).
- Composite foreign keys so rows can only reference rows of the same organization.
- Append-only audit log, approval history, quotation versions and portal responses.
- Plans, limits and features stored as data (`subscription_plans`), seeded with Starter, Professional (default 14-day trial) and Business. Prices are placeholders.
- Private storage buckets (`org-assets`, `documents`) with per-organization folder policies.
- Security headers, CI workflow (lint, type check, tests against Postgres, build).

## Phase 2: Accounts and tenancy (done)

- Sign up with email verification, sign in, sign out, forgot and reset password, resend verification.
- Server-side sessions (HTTP-only cookies refreshed by `src/proxy.ts`), verified with Supabase Auth on every request.
- Organizations created atomically by `create_organization()`: organization, settings, owner membership and trial.
- Roles: owner, admin, manager, sales executive, enforced in `src/lib/permissions.ts` and again in RLS.
- Invitations: hashed single-use tokens, 7-day expiry, revoke and resend, email-matched acceptance, seat limits from the plan.
- Team settings: change roles, remove and restore access (database functions enforce owner/admin rules).
- 7-step onboarding wizard that resumes where it was left; logo upload checks real file content.
- Organization switcher for people in several businesses; business profile settings.
- Notification bell backed by the notifications table; dashboard counts from real records.
- Rate limiting on sign-up, sign-in, password reset, verification resend, invitations and organization creation.
- Tests: 47 (34 database security tests, 13 unit tests).

## Phase 3: Dashboard, customers, catalogue (done)

- Dashboard: date filter (today, last 7 and 30 days, this month, this year, custom), money tiles (quoted, accepted, converted revenue, outstanding, conversion rate) and count tiles (total, drafts, pending approval, sent, accepted, rejected, expiring), payments-per-month chart, status breakdown, recent quotations, pending follow-ups and expiring quotes, top customers and products, recent activity. Everything is computed from rows under RLS, so a sales executive's dashboard shows their own work. Dates follow India time.
- Customers: list with search, status, type and owner filters, pagination; create, edit, archive and restore; billing and shipping address with GSTIN state check; detail page with overview, quotation history, payment history and activity timeline. Sales executives only see and create customers assigned to them.
- Products and services: categories and subcategories (two levels), SKU (unique per business), HSN/SAC, unit, cost and selling price, GST rate, active and optional flags, kind (product, service, charge for installation or delivery), up to 10 images (content-checked, private storage, signed URLs), free-form attributes and variants with their own prices. Plan product limits enforced.
- Sidebar now has Customers and Products.
- Database changes: none (Phase 1 schema already covers these modules).
- Live database updates: `.github/workflows/db-migrations.yml` applies new migrations to Supabase when main changes (checks only, on pull requests).
- Tests: 65 (40 database security tests, 25 unit tests).

## Phase 4: next

Pricing engine, quotation builder, numbering, versions, PDF.
