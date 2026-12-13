# Quotexa setup guide

What you need to configure for Quotexa to run. Each step says who does it and where.
Nothing here needs code changes.

## 1. Supabase (database, login, file storage)

1. Create a project at supabase.com. Region: **Mumbai (ap-south-1)**. Use one project for staging and a separate one for production.
2. Apply the database:
   ```bash
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push            # applies supabase/migrations
   psql "<connection string>" -f supabase/seed.sql   # subscription plans
   ```
3. **Authentication → Sign In / Providers → Email**: keep "Confirm email" **on**. Minimum password length 8.
4. **Authentication → URL Configuration**:
   - Site URL: `https://<your-domain>` (or the Vercel URL)
   - Redirect URLs: `https://<your-domain>/auth/confirm`, `https://<your-domain>/auth/callback`, and `http://localhost:3000/**` for development.
5. **Authentication → Emails → Templates**: paste the branded templates from `supabase/templates/` (see `docs/LAUNCH.md` step 4). They change the link so the login stays on the server (more secure, works across devices):
   - *Confirm signup*: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next={{ .RedirectTo }}`
   - *Reset password*: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery`
   - *Change email address*: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email_change`
6. **Authentication → Emails → SMTP Settings**: enable custom SMTP with Resend (step 3 below) so verification emails come from your domain. Supabase's built-in sender is limited to a few emails an hour.
7. **Project Settings → API Keys**: copy the *publishable* key and the *secret* key for the environment variables below.
8. Make yourself a super admin (needed from Phase 7): in the SQL editor run
   `insert into public.platform_admins (user_id) select id from auth.users where email = 'you@yourdomain.com';`

## 2. Vercel (hosting)

1. Import the GitHub repository `quotexa` in Vercel. Framework: Next.js (detected).
2. Add environment variables (Project Settings → Environment Variables), separately for Preview and Production:

| Variable | Where it comes from | Secret? |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Your domain, e.g. `https://app.quotexa.in` | No |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API | No |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase → API Keys → publishable | No |
| `SUPABASE_SECRET_KEY` | Supabase → API Keys → secret | **Yes** |
| `RESEND_API_KEY` | Resend → API Keys | **Yes** |
| `EMAIL_FROM` | e.g. `Quotexa <no-reply@mail.yourdomain.com>` | No |

Never put a secret in a variable whose name starts with `NEXT_PUBLIC_`.

3. Use a Vercel **Pro** plan before selling: the free Hobby plan does not allow commercial use.

## 3. Resend (email)

1. Create an account at resend.com and add a sending domain, ideally a subdomain such as `mail.yourdomain.com`.
2. Add the DNS records Resend shows (SPF, DKIM, and a DMARC record) at your domain registrar. Wait for "Verified".
3. Create an API key with "Sending access" and put it in `RESEND_API_KEY`.
4. For Supabase SMTP (step 1.6): host `smtp.resend.com`, port `465`, user `resend`, password = the API key.

Without `RESEND_API_KEY`, development prints emails (such as invitation links) to the server console instead of sending them; production refuses to run without it.

## 4. Later phases

- **Razorpay** (Phase 6 and 7): business account with KYC, test keys first. We will need the key id, key secret and a webhook secret.
- **WhatsApp Business Cloud API**: step-by-step in `docs/LAUNCH.md` (Meta app, number, three templates, webhook, four environment variables).

## Local development

```bash
cp .env.example .env.local      # fill in values
npm install
npx supabase start              # needs Docker; prints local URL and keys
npx supabase db reset           # applies migrations and seed.sql
npm run dev                     # http://localhost:3000
```
Local Supabase shows sent emails at http://127.0.0.1:54324 (Mailpit).

## Running the security tests

```bash
DATABASE_ADMIN_URL=postgres://postgres@localhost:5432/postgres npm run db:test   # prints TEST_DATABASE_URL
TEST_DATABASE_URL=postgres://postgres@localhost:5432/quotexa_test npm test
```
The tests run real SQL as each type of user and check that one business can never read or change another's data.
