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

## Phase 3: next

Live dashboard with date filters, customer management, product catalogue (categories, variants, images, attributes), global search.
