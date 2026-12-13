import type { Metadata } from "next";
import Link from "next/link";
import { Prose, PublicShell } from "@/components/layout/public-shell";
import { company, LEGAL_UPDATED } from "@/lib/company";
import { formatDate } from "@/lib/dates";

export const metadata: Metadata = { title: "Terms of service" };

export default function TermsPage() {
  return (
    <PublicShell>
      <Prose>
        <h1>Terms of service</h1>
        <p className="text-sm text-ink-muted">Last updated {formatDate(LEGAL_UPDATED)}</p>
        <p>These terms are an agreement between you (the business using Quotexa, and each person you add to your account) and {company.operator} (&quot;Quotexa&quot;, &quot;we&quot;). By creating an account or using quotexa.in you agree to them.</p>

        <h2>1. The service</h2>
        <p>Quotexa is online software for creating and sending quotations, managing customers and products, tracking follow-ups and recording payments. We may improve, change or remove features; we will tell you in advance about changes that take away something you pay for.</p>

        <h2>2. Your account</h2>
        <ul>
          <li>You must give accurate details and be at least 18 years old and able to enter a contract for your business.</li>
          <li>Keep passwords safe. You are responsible for what people you invite do in your account.</li>
          <li>The owner of a business account controls its plan, billing and members.</li>
        </ul>

        <h2>3. Plans, trial and payment</h2>
        <ul>
          <li>New businesses get a free trial. When it ends you can still view your data, but creating and sending quotations needs a paid plan.</li>
          <li>Prices are shown on our home page in Indian rupees. Paid plans renew automatically each month or year through Razorpay until cancelled.</li>
          <li>If a renewal payment fails and is not recovered, paid features pause until payment is made.</li>
          <li>Cancellations and refunds follow our <Link href="/refunds">cancellation and refund policy</Link>.</li>
        </ul>

        <h2>4. Your data</h2>
        <p>Your quotations, customers, products and files belong to you. You give us permission to store and process them only to provide the service, as described in our <Link href="/privacy">privacy policy</Link>. You are responsible for having the right to upload your customers&apos; details and to contact them, including by email and WhatsApp.</p>

        <h2>5. Acceptable use</h2>
        <p>Do not use Quotexa to send spam or unsolicited marketing, to break any law (including GST and consumer laws), to upload harmful code, to try to access other businesses&apos; data, or to resell the service without our written permission. We may suspend accounts that do.</p>

        <h2>6. Messages sent for you</h2>
        <p>When you send a quotation, reminder or payment link by email or WhatsApp through Quotexa, the message is sent on your behalf and in your business&apos;s name. Send messages only to customers who expect to hear from you. WhatsApp messages are also subject to Meta&apos;s WhatsApp Business policies.</p>

        <h2>7. Availability and support</h2>
        <p>We work to keep Quotexa available at all times, but there may be interruptions for maintenance or reasons beyond our control. Support is by email at <a href={`mailto:${company.supportEmail}`}>{company.supportEmail}</a>.</p>

        <h2>8. Liability</h2>
        <p>Quotexa helps you prepare documents, but you are responsible for checking prices, taxes and terms before sending them. To the extent the law allows, our total liability for any claim is limited to the fees you paid us in the 12 months before it, and we are not liable for indirect losses such as lost profits or business.</p>

        <h2>9. Ending your account</h2>
        <p>You can stop using Quotexa at any time. Ask us to delete your business account and we will delete its data within 30 days, except records we must keep by law. We may close accounts that break these terms, after notice where reasonable.</p>

        <h2>10. Law</h2>
        <p>These terms are governed by the laws of India. Courts in India have jurisdiction over any dispute. Questions: <Link href="/contact">contact us</Link>.</p>
      </Prose>
    </PublicShell>
  );
}
