import type { Metadata } from "next";
import { Prose, PublicShell } from "@/components/layout/public-shell";
import { company, LEGAL_UPDATED } from "@/lib/company";
import { formatDate } from "@/lib/dates";

export const metadata: Metadata = { title: "Cancellation and refund policy" };

export default function RefundsPage() {
  return (
    <PublicShell>
      <Prose>
        <h1>Cancellation and refund policy</h1>
        <p className="text-sm text-ink-muted">Last updated {formatDate(LEGAL_UPDATED)}</p>

        <h2>Free trial</h2>
        <p>Every new business can try Quotexa free for 14 days. No payment is taken during the trial, so please use it to decide whether Quotexa suits you.</p>

        <h2>Cancelling</h2>
        <p>The account owner can cancel a paid plan at any time under Settings &gt; Plan and billing. No further payments are taken, and the plan stays active until the end of the period already paid for.</p>

        <h2>Refunds</h2>
        <ul>
          <li>If you are charged by mistake (for example twice for the same period, or after you cancelled), we refund the extra amount in full.</li>
          <li>If you cancel a yearly plan within 7 days of paying for it, we refund the full amount.</li>
          <li>Otherwise, payments for a period that has started are not refundable, including unused parts of a month or year.</li>
        </ul>
        <p>To ask for a refund, email <a href={`mailto:${company.supportEmail}`}>{company.supportEmail}</a> from your account email with your business name and payment date. Approved refunds are sent to the original payment method through Razorpay within 5 to 7 working days.</p>

        <h2>Delivery</h2>
        <p>Quotexa is online software. Access starts as soon as your account is created or your payment is confirmed; nothing is shipped.</p>

        <h2>Payments to your business</h2>
        <p>Payments your customers make through payment links go to your own Razorpay account. Refunds of those payments are between you and your customer.</p>
      </Prose>
    </PublicShell>
  );
}
