import type { Metadata } from "next";
import Link from "next/link";
import { Prose, PublicShell } from "@/components/layout/public-shell";
import { company, LEGAL_UPDATED } from "@/lib/company";
import { formatDate } from "@/lib/dates";

export const metadata: Metadata = { title: "Privacy policy" };

export default function PrivacyPage() {
  return (
    <PublicShell>
      <Prose>
        <h1>Privacy policy</h1>
        <p className="text-sm text-ink-muted">Last updated {formatDate(LEGAL_UPDATED)}</p>
        <p>This policy explains what personal data {company.operator} collects through quotexa.in, why, and your choices. We follow India&apos;s Digital Personal Data Protection Act, 2023 and the Information Technology Act, 2000.</p>

        <h2>What we collect</h2>
        <ul>
          <li><strong>Account details:</strong> your name, email, phone number and password (stored only in scrambled form).</li>
          <li><strong>Business details:</strong> business name, GSTIN, address and logo.</li>
          <li><strong>Data you add:</strong> customers (names, phone numbers, emails, addresses, GSTIN), products, quotations, follow-ups and payment records. For this data you are the &quot;data fiduciary&quot; and we process it on your instructions.</li>
          <li><strong>Customer responses:</strong> when your customer opens, accepts or rejects a quotation, we record the time, their IP address and browser, and any name or message they type, as proof of the response.</li>
          <li><strong>Usage data:</strong> pages visited and basic device information, to keep the service secure and improve it. We use privacy-friendly analytics without advertising cookies.</li>
        </ul>

        <h2>Why we use it</h2>
        <p>To provide and secure the service, send the emails and WhatsApp messages you ask us to send, process subscription payments, give support, and meet legal obligations. We do not sell personal data or use your customers&apos; data for our own marketing.</p>

        <h2>Who we share it with</h2>
        <p>Only with service providers that help us run Quotexa, under contracts that protect the data:</p>
        <ul>
          <li>Supabase (database and file storage, hosted in Mumbai, India) and Vercel (website hosting).</li>
          <li>Resend (email delivery) and Meta Platforms (WhatsApp messages you choose to send).</li>
          <li>Razorpay (payments). Card and UPI details are entered on Razorpay&apos;s page and never reach us.</li>
        </ul>
        <p>Some providers may process data outside India with appropriate safeguards. We may also disclose data where the law requires.</p>

        <h2>How long we keep it</h2>
        <p>While your account is active, and up to 30 days after you ask us to delete it, except records we must keep longer by law (such as invoices for tax purposes).</p>

        <h2>Security</h2>
        <p>Data is encrypted in transit and at rest. Each business&apos;s data is separated at the database level, access is limited by role, and important actions are logged.</p>

        <h2>Your rights</h2>
        <p>You can access and correct your details in the app, and ask us to delete your account or to tell you what data we hold about you. If you are a customer of a business that uses Quotexa, please contact that business first; we will help them respond.</p>

        <h2>Grievance officer and contact</h2>
        <p>Email <a href={`mailto:${company.supportEmail}`}>{company.supportEmail}</a>. We reply within 7 days and resolve grievances within 30 days. See also our <Link href="/contact">contact page</Link>.</p>
      </Prose>
    </PublicShell>
  );
}
