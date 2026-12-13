import type { Metadata } from "next";
import Link from "next/link";
import { Prose, PublicShell } from "@/components/layout/public-shell";
import { company } from "@/lib/company";

export const metadata: Metadata = { title: "Contact us" };

export default function ContactPage() {
  return (
    <PublicShell>
      <Prose>
        <h1>Contact us</h1>
        <p>We&apos;re happy to help with setup, questions, billing or anything else.</p>
        <ul>
          <li>Email: <a href={`mailto:${company.supportEmail}`}>{company.supportEmail}</a> (we reply within 1 working day)</li>
          {company.phone && <li>Phone: <a href={`tel:${company.phone.replace(/[^+0-9]/g, "")}`}>{company.phone}</a> (Monday to Saturday, 10 AM to 6 PM)</li>}
          {company.legalName && <li>Business: {company.legalName}</li>}
          {company.address && <li>Address: {company.address}</li>}
        </ul>
        <p>Looking for how-to guides? Visit the <Link href="/help">help centre</Link>.</p>
      </Prose>
    </PublicShell>
  );
}
