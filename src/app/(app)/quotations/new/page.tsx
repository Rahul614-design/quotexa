import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { QuotationBuilder } from "@/features/quotations/builder";
import { addDays, localDate } from "@/lib/dates";
import { requirePagePermission } from "@/server/auth/session";
import { loadBuilderData } from "@/server/services/quotation-builder-data";

export const metadata: Metadata = { title: "New quotation" };

export default async function NewQuotationPage({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  const { membership } = await requirePagePermission("quotations.create");
  const { customer } = await searchParams;
  const data = await loadBuilderData(membership);
  const today = localDate(new Date());
  const preselected = data.customers.find((c) => c.id === customer);
  return (
    <>
      <PageHeader title="New quotation" description="Prices, discounts and GST are calculated on the server from your catalogue." />
      <QuotationBuilder
        initial={{
          customerId: preselected?.id,
          placeOfSupply: preselected?.stateCode ?? null,
          quoteDate: today,
          validUntil: addDays(today, data.settings.default_validity_days),
          pricesIncludeTax: data.settings.prices_include_tax,
          terms: data.settings.default_terms ?? "",
          paymentTerms: data.settings.default_payment_terms ?? "",
        }}
        customers={data.customers}
        products={data.products}
        members={data.members}
        canChooseOwner={data.canChooseOwner}
        allowManualNumber={data.settings.allow_manual_numbering}
      />
    </>
  );
}
