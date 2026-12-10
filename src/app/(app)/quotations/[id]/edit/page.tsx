import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { QuotationBuilder } from "@/features/quotations/builder";
import { can } from "@/lib/permissions";
import { requirePagePermission } from "@/server/auth/session";
import { loadBuilderData } from "@/server/services/quotation-builder-data";
import { EDITABLE_STATUSES, quotationToInput } from "@/server/services/quotations";

export const metadata: Metadata = { title: "Edit quotation" };

export default async function EditQuotationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ duplicated?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { user, membership } = await requirePagePermission("quotations.create");
  const loaded = await quotationToInput(id, membership.organizationId);
  if (!loaded) notFound();
  const q = loaded.quotation;
  const canEdit = q.owner_id === user.id || can(membership.role, "quotations.view_all");
  const editable = (EDITABLE_STATUSES as readonly string[]).includes(q.status);
  if (!canEdit || !editable) {
    return (
      <>
        <PageHeader title={`Edit ${q.number}`} />
        <Alert tone="error">
          {!canEdit ? "Only the quotation's owner or a manager can edit it." : `This quotation is ${q.status} and can no longer be edited. Duplicate it to make a new one.`}{" "}
          <Link href={`/quotations/${id}`} className="font-medium underline">Back to quotation</Link>
        </Alert>
      </>
    );
  }
  const data = await loadBuilderData(membership);
  // A customer that was archived since must still show in the picker.
  if (!data.customers.some((c) => c.id === loaded.input.customerId)) data.customers.unshift({ id: loaded.input.customerId, label: "Current customer (archived or inactive)", stateCode: null });
  return (
    <>
      <PageHeader title={`Edit ${q.number}`} description={`Version ${q.version}`} />
      {sp.duplicated && <Alert tone="success" className="mb-6">Copied into a new draft with today&rsquo;s catalogue prices. Review and save.</Alert>}
      {q.status !== "draft" && <Alert className="mb-6">This quotation was {String(q.status).replace("_", " ")}. Saving changes keeps the old one in version history and starts version {q.version + 1} as a draft, which needs to be sent again.</Alert>}
      <QuotationBuilder
        initial={loaded.input}
        customers={data.customers}
        products={data.products}
        members={data.members}
        canChooseOwner={data.canChooseOwner}
        allowManualNumber={false}
        number={q.number}
      />
    </>
  );
}
