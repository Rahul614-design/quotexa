# Launch setup (Phase 8)

Everything below is done in your own accounts. Nothing here needs code changes.
Do the steps in order; each one says how to check it worked.

## 1. Daily job (2 minutes)

Without this, quotations don't expire, trials don't end and reminder emails don't go out.

1. Vercel > quotexa > Settings > Environment Variables > Add.
2. Key `CRON_SECRET`, value: any long random text (for example 40 letters and numbers you type at random), environment Production, type Secret.
3. Deployments > latest Production deployment > ⋯ > Redeploy.
4. Check: Super admin panel (`/admin`) > System health shows "Daily job: CRON_SECRET set".

## 2. Support email address

Razorpay, Meta and your customers need an address that receives mail. The site shows `support@quotexa.in`.

1. Hostinger > Emails: create the mailbox `support@quotexa.in` (or a forwarder to your Gmail).
2. Optional, in Vercel (type Config, Production + Preview): `NEXT_PUBLIC_SUPPORT_EMAIL` if you want a different address, and `NEXT_PUBLIC_COMPANY_NAME`, `NEXT_PUBLIC_COMPANY_ADDRESS`, `NEXT_PUBLIC_SUPPORT_PHONE`. Razorpay's website check asks for the business name and address on the Contact page.

Note: if Hostinger email is turned on, keep its MX records for `quotexa.in`. Resend uses the separate subdomain `mail.quotexa.in`, so the two don't clash.

## 3. Email sending with Resend (15 minutes, then DNS wait)

1. Sign up at resend.com (free plan: 3,000 emails a month, 100 a day).
2. Domains > Add domain > `mail.quotexa.in`, region Tokyo or the closest to India offered.
3. Resend shows 3 or 4 DNS records (an MX and TXT for `send.mail`, a TXT for `resend._domainkey.mail`, and optionally DMARC). In Hostinger > Domains > quotexa.in > DNS / Nameservers, add each record exactly as shown. In Hostinger the "Name" is the part before `.quotexa.in`.
4. Back in Resend click Verify. It usually turns green within an hour.
5. Resend > API Keys > Create, permission "Sending access", domain `mail.quotexa.in`. Copy it once.
6. Vercel > Environment Variables (Production, type Secret): `RESEND_API_KEY` = the key; and (type Config) `EMAIL_FROM` = `Quotexa <no-reply@mail.quotexa.in>`. Redeploy.
7. Check: `/admin` System health shows Email set. Invite a test address under Settings > Team and see that the email arrives.

## 4. Sign-up and password emails through Resend (Supabase)

Supabase's built-in sender only sends a few emails an hour, and its templates can't be changed until custom SMTP is on.

1. Supabase > project quotexa > Authentication > Emails > SMTP Settings > Enable custom SMTP:
   - Sender email `no-reply@mail.quotexa.in`, sender name `Quotexa`
   - Host `smtp.resend.com`, port `465`, username `resend`, password = the Resend API key
   - Save.
2. Authentication > Rate Limits: set "Emails sent per hour" to 100.
3. Authentication > Emails > Templates. For each template, set the subject and paste the HTML from `supabase/templates/`:

| Template | Subject | File |
| --- | --- | --- |
| Confirm signup | Confirm your email for Quotexa | `confirmation.html` |
| Reset password | Reset your Quotexa password | `recovery.html` |
| Change email address | Confirm your new email for Quotexa | `email_change.html` |
| Magic link | Your Quotexa sign-in link | `magic_link.html` |
| Invite user | You're invited to Quotexa | `invite.html` |

   Under Notifications, turn on "Password changed" with subject `Your Quotexa password was changed` and `password_changed_notification.html`.
4. Check: sign up with a new test address (for example yourname+test@gmail.com). The email comes from Quotexa, and the button signs you in even if opened on another device.

## 5. WhatsApp sending (Meta) — about 1 to 3 days including Meta's review

Quotexa sends from one Quotexa WhatsApp number. Messages say which business they're from. Meta charges about ₹0.15 per message (utility rate, India); the plans include 300 (Professional) and 2,000 (Business) messages a month, changeable in `/admin/plans`.

You need: a phone number that is **not** already on WhatsApp or WhatsApp Business app (a new SIM is easiest), and the support email from step 2.

1. business.facebook.com: create a Meta Business portfolio for Quotexa (business name, your name, business email). Later, Settings > Business info > Start verification (needs GST or Udyam certificate); verified businesses get higher sending limits.
2. developers.facebook.com > My Apps > Create app > use case "Connect with customers through WhatsApp" > choose your business portfolio.
3. In the app: WhatsApp > API Setup > Add phone number. Display name `Quotexa`, category "Professional services", then verify the number by SMS. Meta reviews the display name (usually within a day).
4. App settings > Basic: add Privacy policy URL `https://quotexa.in/privacy`, Terms URL `https://quotexa.in/terms`, an app icon, category Business. Copy the **App secret** (click Show).
5. Permanent token: Business settings > Users > System users > Add (name `quotexa-server`, role Admin) > Assign assets: your app (full control) and your WhatsApp account (full control) > Generate token, app = yours, expiry Never, permissions `whatsapp_business_messaging` and `whatsapp_business_management`. Copy it once.
6. WhatsApp Manager > Message templates > Create template, category **Utility**, language **English**, for each of the three below. Use exactly these names and texts (the sample values are only for Meta's review):

   **quotexa_quotation**
   - Body: `Hello {{1}}, {{2}} has sent you quotation {{3}} for {{4}}, valid until {{5}}. Tap the button below to view, download or accept it.`
   - Button: Visit website, "View quotation", dynamic URL `https://quotexa.in/q/{{1}}`
   - Samples: Anita Sharma · Tiwari Interiors · QT/2026-27/0001 · ₹29,500.00 · 31 Dec 2026 · button sample `AbCdEf123456`

   **quotexa_quotation_reminder**
   - Body: `Hello {{1}}, a reminder from {{2}}: quotation {{3}} for {{4}} is valid until {{5}}. Tap the button below to view it or reply with any questions.`
   - Button: Visit website, "View quotation", dynamic URL `https://quotexa.in/q/{{1}}`
   - Same samples.

   **quotexa_payment_request**
   - Body: `Hello {{1}}, {{2}} has requested a payment of {{3}} for quotation {{4}}. Pay securely using this link: {{5}} Thank you for your business.`
   - No button. Samples: Anita Sharma · Tiwari Interiors · ₹10,000.00 · QT/2026-27/0001 · https://rzp.io/rzp/abc123

7. Webhook: app > WhatsApp > Configuration > Edit. Callback URL `https://quotexa.in/api/webhooks/whatsapp`, Verify token = any text you choose (keep it for step 8). Do step 8 first, then click Verify and save, then Manage > subscribe to `messages`.
8. Vercel > Environment Variables (Production, type Secret), then redeploy:
   - `WHATSAPP_ACCESS_TOKEN` = the token from step 5
   - `WHATSAPP_PHONE_NUMBER_ID` = the "Phone number ID" on WhatsApp > API Setup (a long number, not the phone number itself)
   - `WHATSAPP_APP_SECRET` = the app secret from step 4
   - `WHATSAPP_VERIFY_TOKEN` = the text you chose in step 7
9. Payment method: WhatsApp Manager > Settings > Payment methods > add a card, otherwise Meta stops sending after the free allowance.
10. Check: `/admin` System health shows WhatsApp set. Send a test quotation to your own mobile with "Send it on WhatsApp" ticked. Reply to it, and a notification appears in Quotexa.

Until all templates show "Active", sending falls back to a clear message and the usual "Share on WhatsApp" button still works.

## 6. Razorpay (when you're ready to take payments)

See "Go-live checklist" under "Plan prices and paid access" in `docs/PHASES.md`. Razorpay's website check looks for the Contact, Terms, Privacy and Cancellation and refunds pages, which are now linked in the footer.

## 7. Before inviting real customers

- Vercel: move to the Pro plan (Hobby doesn't allow commercial use).
- Supabase: move to the Pro plan for daily backups, and turn on Authentication > Attack Protection > "Prevent use of leaked passwords".
- Read the Terms, Privacy and Cancellation and refunds pages and change anything that doesn't match how you want to run Quotexa (for example the 7-day refund window for yearly plans). It's worth having a lawyer look at them once.
