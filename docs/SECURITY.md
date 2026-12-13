# Security review (Phase 8, December 2026)

What was checked before launch, what was found, and what is left for the account owner.

## Checked and fine

- **Tenant isolation.** Every table in `public` has row level security on. The database tests run real SQL as each kind of user and check one business can never read or change another's data.
- **Server-only functions.** Every `security definer` function sets `search_path = ''`. Functions that write quotations, payments, portal responses and subscriptions are executable only by the server's service role; browser roles get "permission denied". The only function open to signed-out visitors is the invitation preview, which needs the 32+ character invitation code.
- **Server actions and routes.** Each server action checks the signed-in user and their permission before doing anything (`authorize`, `requireOrg`, `authorizePlatformAdmin`). The quotation PDF route relies on RLS; the customer PDF route needs a valid link and is rate limited.
- **Webhooks and the daily job.** Razorpay and WhatsApp webhooks check the HMAC signature on the raw body with a constant-time comparison before reading anything; Razorpay events are stored once so retries are harmless. The daily job needs `CRON_SECRET` as a bearer token, compared in constant time.
- **Customer links and invitations.** Random tokens, stored only as SHA-256 hashes; only the newest customer link works; links can be turned off.
- **Sign-in.** Rate limits on sign-up, sign-in (per IP and per email), password reset and verification emails. Same answer whether or not an account exists. Redirects after sign-in only go to paths on this site. Email links verify on the server (`/auth/confirm` with `token_hash`).
- **Uploads.** File content is checked (not just the extension), stored in private buckets and served by short-lived signed URLs.
- **Secrets.** All secrets are server-only (`server-only` import guard); none use the `NEXT_PUBLIC_` prefix.
- **Dependencies.** `npm audit --omit=dev`: 0 known vulnerabilities.
- **Output.** React escapes page text; email HTML escapes every value; CSV exports guard against formula injection.

## Fixed in this phase

- Added a **Content-Security-Policy**: scripts, styles, fonts and connections only from quotexa.in (images also from Supabase storage), no plugins, no framing, forms post only to the site or Razorpay. Inline scripts stay allowed because Next.js needs them.
- The default sender address pointed at an unowned domain (`quotexa.app`); it is now `no-reply@mail.quotexa.in`.
- WhatsApp sending is limited per person (60 an hour) and per business (monthly plan allowance, enforced in the database in one step), so a mistake or a compromised account can't run up Meta charges. The activity log keeps only the last 4 digits of the phone number a message went to.

## For the owner (settings in dashboards)

- Supabase Pro: daily backups and point-in-time recovery; "Prevent use of leaked passwords" (Authentication > Attack Protection).
- Supabase Authentication > Rate limits: keep email sending limits modest (100 an hour) once custom SMTP is on.
- Turn on two-factor sign-in for your Vercel, Supabase, GitHub, Resend, Razorpay, Hostinger and Meta accounts. Anyone with those can reach customer data.
- Keep the number of platform admins (`platform_admins`) to yourself.

## Known limits (accepted for launch)

- `script-src 'unsafe-inline'` is needed by Next.js without per-request nonces. Moving to nonces would turn off static pages; revisit if third-party scripts are ever added.
- Rate limits are per IP and per email; a distributed attack on sign-in is left to Supabase Auth's own limits.
