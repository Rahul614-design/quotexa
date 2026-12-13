import { BadgeIndianRupee, FilePlus2, MessageCircle, ShieldCheck, ThumbsUp } from "lucide-react";

const steps = [
  { icon: FilePlus2, title: "Create", body: "Pick products, rates and GST" },
  { icon: ShieldCheck, title: "Approve", body: "Big discounts go to the owner" },
  { icon: MessageCircle, title: "Send", body: "Email or WhatsApp, with a PDF" },
  { icon: ThumbsUp, title: "Accept", body: "Customer accepts online" },
  { icon: BadgeIndianRupee, title: "Get paid", body: "Track advances and balances" },
];

/**
 * The five steps of a quotation on one line, with a light that travels
 * along it and wakes each step as it passes. CSS only (see .flow in
 * globals.css); with reduced motion it is a plain, still list.
 */
export function FlowTrack() {
  return (
    <section className="mx-auto max-w-6xl px-6 py-16">
      <h2 className="reveal text-2xl font-semibold tracking-tight text-navy-900">From first quote to final payment</h2>
      <p className="reveal mt-2 max-w-2xl text-ink-muted">Every quotation moves through the same clear steps, and everyone on your team can see where it stands.</p>
      <ol className="flow relative mt-10 grid md:grid-cols-5">
        {/* The line runs between the first and last step's centres. */}
        <li aria-hidden className="absolute inset-y-10 left-6 w-px bg-line md:inset-x-[10%] md:inset-y-auto md:top-6 md:h-px md:w-auto">
          <span className="flow-pulse" />
        </li>
        {steps.map(({ icon: Icon, title, body }, i) => (
          <li key={title} className="reveal relative flex h-20 items-center gap-4 md:h-auto md:flex-col md:items-center md:gap-3 md:text-center">
            <span
              className="flow-node relative grid size-12 shrink-0 place-items-center rounded-full border border-line bg-white text-brand-600 shadow-card"
              style={{ "--i": i } as React.CSSProperties}
            >
              <Icon className="size-5" aria-hidden />
            </span>
            <span>
              <span className="block font-semibold text-navy-900">{title}</span>
              <span className="block text-sm text-ink-muted">{body}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
