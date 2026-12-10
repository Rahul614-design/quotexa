"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "@/lib/action-result";
import { quotationSettingsSchema } from "@/lib/validation/settings";
import { authorize } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { fromDbError, UserFacingError } from "@/server/errors";
import { logActivity } from "@/server/services/activity";
import { formToObject, runAction } from "./run";

export async function saveQuotationSettings(_prev: FormState, formData: FormData) {
  return runAction(quotationSettingsSchema, formToObject(formData), async (input) => {
    const { user, membership } = await authorize("org.update");
    const supabase = await createClient();
    const org = membership.organizationId;
    const [{ data: current }, { data: branding }] = await Promise.all([
      supabase.from("organization_settings").select("brand_color, next_quotation_number").eq("organization_id", org).single(),
      supabase.rpc("org_has_feature", { p_org: org, p_feature: "custom_branding" }),
    ]);
    if (!current) throw new UserFacingError("Settings not found.", "not_found");
    if (input.brandColor.toLowerCase() !== current.brand_color.toLowerCase() && branding !== true) {
      throw new UserFacingError("Custom quotation colours are part of the Professional plan.", "plan_limit");
    }
    const { error } = await supabase
      .from("organization_settings")
      .update({
        quotation_prefix: input.quotationPrefix,
        quotation_number_format: input.quotationNumberFormat,
        quotation_seq_padding: input.quotationSeqPadding,
        allow_manual_numbering: input.allowManualNumbering,
        default_validity_days: input.defaultValidityDays,
        default_terms: input.defaultTerms,
        default_payment_terms: input.defaultPaymentTerms,
        prices_include_tax: input.pricesIncludeTax,
        round_off_total: input.roundOffTotal,
        default_tax_rate: input.defaultTaxRate,
        minimum_margin_percent: input.minimumMarginPercent,
        brand_color: input.brandColor,
        signature_label: input.signatureLabel,
      })
      .eq("organization_id", org);
    if (error) throw fromDbError(error, "We couldn't save the settings.");
    // The next number is a server-controlled column: only allow moving it forward, via the server.
    if (input.nextQuotationNumber && input.nextQuotationNumber > current.next_quotation_number) {
      const { createAdminClient } = await import("@/server/db/admin");
      const { error: e2 } = await createAdminClient().from("organization_settings").update({ next_quotation_number: input.nextQuotationNumber }).eq("organization_id", org).lt("next_quotation_number", input.nextQuotationNumber);
      if (e2) throw fromDbError(e2, "We couldn't update the next number.");
    }
    await logActivity({ organizationId: org, actorId: user.id, entityType: "organization", entityId: org, action: "settings_updated", metadata: { section: "quotations" } });
    revalidatePath("/settings/quotations");
    return { ok: true, data: undefined, message: "Settings saved." };
  });
}
