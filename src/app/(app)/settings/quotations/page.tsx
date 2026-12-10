import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { QuotationSettingsForm, type QuotationSettings } from "@/features/settings/quotation-settings-form";
import { localDate } from "@/lib/dates";
import { previewNumber } from "@/lib/quotation-number";
import { requirePagePermission } from "@/server/auth/session";
import { createClient } from "@/server/db/server";

export const metadata: Metadata = { title: "Quotation settings" };

export default async function QuotationSettingsPage() {
  const { membership } = await requirePagePermission("org.update");
  const supabase = await createClient();
  const [{ data, error }, { data: canBrand }] = await Promise.all([
    supabase.from("organization_settings").select("*").eq("organization_id", membership.organizationId).single(),
    supabase.rpc("org_has_feature", { p_org: membership.organizationId, p_feature: "custom_branding" }),
  ]);
  if (error) throw new Error(`Could not load settings: ${error.message}`);
  const s = data as QuotationSettings;
  return (
    <>
      <PageHeader title="Quotation settings" description="Numbering, defaults and how your PDFs look." />
      <Card><CardContent className="pt-6"><QuotationSettingsForm s={s} preview={previewNumber(s, localDate(new Date()))} canBrand={canBrand === true} /></CardContent></Card>
    </>
  );
}
