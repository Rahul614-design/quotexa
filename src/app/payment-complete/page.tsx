import type { Metadata } from "next";
import { CheckCircle2, Clock } from "lucide-react";

export const metadata: Metadata = { title: "Payment", robots: { index: false } };

/**
 * Where Razorpay sends the customer after paying. This page only says thank you:
 * the payment is recorded from Razorpay's signed webhook, never from these
 * query parameters, which anyone could type.
 */
export default async function PaymentCompletePage({ searchParams }: { searchParams: Promise<{ razorpay_payment_link_status?: string }> }) {
  const { razorpay_payment_link_status: status } = await searchParams;
  const paid = status === "paid";
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-4">
      <div className="max-w-md rounded-card border border-line bg-white p-8 text-center shadow-sm">
        {paid ? <CheckCircle2 className="mx-auto size-10 text-emerald-600" /> : <Clock className="mx-auto size-10 text-amber-600" />}
        <h1 className="mt-4 text-xl font-semibold text-navy-900">{paid ? "Thank you for your payment" : "Payment not completed"}</h1>
        <p className="mt-2 text-sm text-ink-muted">
          {paid ? "Your payment has been received. The business will send you a receipt." : "If money was deducted, it will be confirmed shortly or refunded by your bank. You can use the same link again to pay."}
        </p>
      </div>
    </main>
  );
}
