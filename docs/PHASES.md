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

## Phase 4: Pricing, quotations, PDF (done)

- Pricing engine (`src/lib/pricing/engine.ts`): pure, decimal-only, tested. Order: list price (GST removed first if prices include tax), pricing rules (best exclusive rule plus stackable rules; quantity breaks, customer, category and product rules with date windows), manual line discount, quote-level discount spread across lines to the paisa, then GST per line (CGST+SGST within the state, IGST across states). Optional lines are priced but not totalled. Charges (installation, delivery, packaging) are taxed. Gross profit, margin, effective discount and minimum-margin warnings.
- The server reloads catalogue prices, cost and GST for every catalogue line on each save and preview; only custom lines carry typed prices.
- Quotation builder: customer, title, dates, place of supply, owner, items from the catalogue (with variants) or custom, quantities, line and quote discounts, charges, terms, notes, internal notes, live server-priced totals.
- Quotations list (search, status and owner filters, pagination) and detail page (items, totals, profit, terms, activity, version history).
- Automatic numbering with a configurable format (`{prefix} {fy} {yyyy} {mm} {seq}`), optional manual numbers, next number can be moved forward.
- Edit, duplicate (re-priced from today's catalogue), delete draft, mark as sent, customer accepted / rejected (with reason), cancel. Accepted, rejected, expired and cancelled quotations cannot be edited. Editing a sent quotation keeps the old version and starts the next version as a draft. Stale saves are rejected (optimistic locking).
- PDF: A4, logo, business and customer details, GSTIN, HSN/SAC, discounts, CGST/SGST or IGST, charges, round off, amount in words (lakh/crore), optional items, terms, payment terms, signature block, page numbers, brand colour. Any saved version can be downloaded.
- Quotation settings page: numbering, validity, default terms, tax-inclusive prices, round off, minimum margin, PDF colour (Professional plan), signature label.
- Plan limit: quotations per month (counted when created; deleting drafts does not give quota back).
- Database changes: migration `20261211000100_quotation_functions.sql` adds `save_quotation()` and `transition_quotation()` (service role only, one transaction each) and helpers. No table changes.
- Tests: 93 (47 database, 46 unit), including 19 pricing tests and PDF rendering.

## Phase 5: Approvals, customer portal, follow-ups (done)

- Approval rules (Settings > Approval rules, Business plan and above): trigger on discount %, margin %, quotation total or any single line discount, with the approver role (manager, admin, owner) and level. Matching quotations must be submitted for approval before they can be sent.
- Approvals page: pending requests for the roles you can approve, approve or reject with a comment (a reason is required to reject). Levels are approved in order. People cannot approve their own quotations unless they are the owner. Rejecting returns the quotation to draft. Editing an approved quotation keeps the approval only if discount, margin and total did not change.
- Pricing rules page (Settings > Pricing rules): quantity breaks, customer, category and product discounts with dates, priority and stacking. The pricing engine from Phase 4 applies them.
- Send quotation: marks it sent, creates a private customer link (older links are turned off), and offers copy link, email (once Resend is set up) and a WhatsApp message with the link. Links can be turned off at any time.
- Customer portal (`/q/<link>`, no sign-in): branded quotation view, PDF download, accept (with the signer's name), reject (with a reason) or ask for changes. Responses are rate limited and recorded with time, IP and browser. The first view marks the quotation as viewed and notifies the owner.
- Follow-ups: calls, visits, WhatsApp, email and meetings with due times, assigned person and outcome notes; overdue view; on customers and quotations; sales executives see their own.
- In-app notifications for approval requests, decisions and customer responses.
- Daily job (`/api/cron/daily`, 9:00 AM India time): expires quotations past their validity date, and emails each person their due follow-ups once email is set up.
- Database changes: migration `20261211000200_approvals_portal.sql` adds `request_approval()`, `decide_approval()`, `portal_lookup()`, `portal_respond()`, `expire_quotations()` and updates `save_quotation()` and `transition_quotation()` (all service role only). No table changes.
- Tests: 105 (59 database, 46 unit), including 12 for approvals and the portal.
- Configuration: add `CRON_SECRET` (any long random text) in Vercel > Settings > Environment Variables (Production) so the daily job can run. Email needs `RESEND_API_KEY` and `EMAIL_FROM`.

## Phase 6: Payments, Razorpay payment links, reports (done)

- Record payments on a quotation (UPI, bank transfer, cash, cheque, card, other) with date, reference and notes. Partial payments and advances (paid before the customer accepts) are supported. The database checks every amount against the balance due, so nobody can record more than is owed.
- Automatic receipt numbers (RCPT/2026-27/0001) and a receipt PDF with amount in words, received to date and balance due. Void a payment with a reason; the receipt stays on record marked VOID.
- Razorpay payment links (only when the Razorpay keys are set): ask for an advance or the full balance, copy or WhatsApp the link. When the customer pays, Razorpay's signed webhook records the payment, makes the receipt and notifies the quotation owner. Open links reserve their amount; they can be cancelled. Card details never reach Quotexa.
- Payments page: everything received in a date range, by mode and status, with totals and receipts.
- Reports page with CSV download per section: monthly quoted, accepted and received (chart and table), conversion rate, revenue by customer, outstanding payments, pending and expired quotations, discount analysis. Business plan adds revenue and profit by product and the sales team table (conversion, average discount, profit per salesperson). Sales executives see only their own figures.
- Database changes: migration `20261212000100_payments_reports.sql` adds receipt numbering columns to organization settings and the payment link URL to payments, plus service-role-only functions `record_payment`, `void_payment`, `check_link_amount`, `add_payment_link`, `capture_link_payment`, `close_payment_link` and `sales_report`.
- Tests: 117 in total, including 8 for payments and reports, webhook signatures and CSV safety.
- Configuration for online payments (optional): in Vercel add `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`. In Razorpay Dashboard > Webhooks add `https://quotexa.in/api/webhooks/razorpay` with the same secret and the events `payment_link.paid`, `payment_link.expired`, `payment_link.cancelled`.

## Phase 7: Subscription billing and super admin panel (done)

- Plan and billing page (Settings > Plan and billing): current plan and status, trial days left, usage against every limit (team members including open invites, quotations this month, products, storage) with bars, and plan cards with a monthly/yearly switch. Only the owner can change plans; admins can look.
- Free plans (price 0) switch at once. Paid plans open Razorpay's subscription checkout; the plan changes only when Razorpay's signed webhook confirms payment. Failed renewals mark the plan "payment due"; cancelling keeps the plan to the end of the paid period. Switching is refused if current usage is above the new plan's limits.
- Trials: the daily job ends trials past their end date, turns plan features off and tells the owner. The dashboard shows a banner when a plan has ended or a payment failed.
- Super admin panel at `/admin` (only for people in `platform_admins`; everyone else gets a 404):
  - Overview: organizations, users, quotations, monthly recurring revenue, subscriptions by status and plan, system health (database, email, Razorpay, daily job, webhook failures) and recent webhooks.
  - Organizations: search and filter, details, members, usage, activity; suspend (with reason) or reactivate; change plan, status, trial end or paid-until date.
  - Plans: edit prices, trial days, limits, features, Razorpay plan ids, visibility, archive; create new plans.
  - Announcements: publish a banner to every signed-in user, with optional start and end times.
- Every admin change is written to the audit log as a platform admin action.
- Database changes: migration `20261212000200_billing_admin.sql` adds pending plan, pending cycle and checkout URL to organization subscriptions, and functions `org_usage`, `choose_free_plan`, `start_paid_plan`, `apply_subscription_event`, `expire_trials`, `platform_stats`.
- Tests: 126 in total, including 5 database tests for billing and platform admin access and 4 unit tests for the admin forms.
- Configuration:
  - Make yourself a platform admin: in Supabase > SQL Editor run `insert into public.platform_admins (user_id, note) select id, 'founder' from auth.users where email = 'YOUR LOGIN EMAIL';`
  - Plan prices are set (see "Plan prices and paid access" below) and can be changed in `/admin/plans`.
  - To sell paid plans online: add the Razorpay keys and webhook (see below). Razorpay plans are created automatically.

## Plan prices and paid access (2026-12-13)

- Prices (include GST, if any): Starter ₹499/month or ₹4,990/year; Professional ₹1,499/month or ₹14,990/year; Business ₹3,999/month or ₹39,990/year. Yearly is 10 months' price (2 months free). New businesses get a 14-day Professional trial with no card.
- After the trial ends, or when a paid plan is cancelled or Razorpay gives up collecting a renewal (`subscription.halted`), the business can sign in and see everything, and edit drafts, but can't create new quotations or send quotations until it chooses a plan. A failed payment that Razorpay is still retrying (`subscription.pending`) keeps everything working. Enforced in the database by the `quotations_require_live_subscription` trigger and `org_subscription_live()`.
- Razorpay plans: at checkout the app reuses the plan id saved on the Quotexa plan if its price and cycle still match, otherwise creates a new Razorpay plan and saves its id. Changing a price in `/admin/plans` therefore just works; existing subscribers stay on their old price.
- Homepage shows a pricing section read from the plans table.
- Go-live checklist (Rahul, in Razorpay and Vercel):
  1. Razorpay account activated (KYC done) and Subscriptions enabled.
  2. Razorpay Dashboard > Account & Settings > API keys: generate Live keys.
  3. Razorpay Dashboard > Account & Settings > Webhooks > Add new webhook: URL `https://quotexa.in/api/webhooks/razorpay`, a secret of your choice, and the events `payment_link.paid`, `payment_link.expired`, `payment_link.cancelled`, `subscription.activated`, `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.cancelled`, `subscription.completed`, `subscription.resumed`.
  4. Vercel > quotexa > Settings > Environment Variables (Production), type Secret: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`. Then redeploy.

## Phase 8: Launch readiness (code done; account setup in docs/LAUNCH.md)

- WhatsApp Cloud API, from one Quotexa number: tick "Send it on WhatsApp" when sending a quotation or creating a payment link, and "WhatsApp reminder" on sent quotations (sends a fresh link). Three Utility templates (`quotexa_quotation`, `quotexa_quotation_reminder`, `quotexa_payment_request`; exact text in docs/LAUNCH.md). Delivery status (sent, delivered, read, failed) shows on the quotation page; failures and customer replies arrive as notifications to the sender. Without the WhatsApp variables, the old "Share on WhatsApp" button is used.
- Plan feature `whatsapp` (Professional, Business) and new limit `max_whatsapp_per_month` (Starter 0, Professional 300, Business 2,000; editable in /admin/plans; shown on Plan and billing). Each person can send 60 an hour.
- Email: default sender `no-reply@mail.quotexa.in`; branded Supabase auth emails in `supabase/templates/` (confirm signup, reset password, change email, magic link, invite, password changed), also wired into `supabase/config.jsonc` for local development.
- Daily job: no code change; needs `CRON_SECRET` in Vercel.
- Security review (docs/SECURITY.md): Content-Security-Policy added; everything else checked and listed.
- Help centre at /help (10 articles), and Contact, Terms of service, Privacy policy, Cancellation and refunds pages linked from the footer (Razorpay and Meta need them). Help centre in the app sidebar.
- System health in /admin shows WhatsApp.
- Database changes: migration `20261214000100_whatsapp.sql` adds `whatsapp_messages` (server only), `use_whatsapp_quota()`, `refund_whatsapp_quota()`, WhatsApp usage in `org_usage()`, and the monthly allowance on existing plans.
- Configuration: see docs/LAUNCH.md (CRON_SECRET, support mailbox, Resend + DNS, Supabase SMTP + templates, Meta/WhatsApp, Razorpay).
- Tests: 144 in total, including 8 unit and 4 database tests for WhatsApp.
