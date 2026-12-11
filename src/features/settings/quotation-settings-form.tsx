"use client";


import { Field, FormMessage, SubmitButton, a11y, fieldError, useFormAction } from "@/components/forms/form-parts";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { GST_RATES } from "@/lib/india";
import { saveQuotationSettings } from "@/server/actions/settings";

export type QuotationSettings = {
  quotation_prefix: string; quotation_number_format: string; quotation_seq_padding: number; next_quotation_number: number; allow_manual_numbering: boolean;
  default_validity_days: number; default_terms: string | null; default_payment_terms: string | null; prices_include_tax: boolean; round_off_total: boolean;
  default_tax_rate: string | number; minimum_margin_percent: string | number | null; brand_color: string; signature_label: string;
};

export function QuotationSettingsForm({ s, preview, canBrand }: { s: QuotationSettings; preview: string; canBrand: boolean }) {
  const [state, action, , actionOnReset] = useFormAction(saveQuotationSettings, null);
  const e = (n: string) => fieldError(state, n);
  const check = (name: string, label: string, checked: boolean, hint?: string) => (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={checked} className="mt-0.5 size-4 accent-brand-600" />
      <span>{label}{hint && <span className="block text-xs text-ink-subtle">{hint}</span>}</span>
    </label>
  );
  return (
    <form action={action} onReset={actionOnReset} className="grid gap-8">
      <FormMessage state={state} />
      <section className="grid gap-4 sm:grid-cols-2">
        <h2 className="text-base font-semibold sm:col-span-2">Numbering</h2>
        <Field label="Prefix" htmlFor="quotationPrefix" error={e("quotationPrefix")} hint="e.g. QT or TI">
          <Input {...a11y("quotationPrefix", e("quotationPrefix"))} defaultValue={s.quotation_prefix} maxLength={12} />
        </Field>
        <Field label="Format" htmlFor="quotationNumberFormat" error={e("quotationNumberFormat")} hint={<>Tokens: {"{prefix} {fy} {yyyy} {mm} {seq}"}. Next number looks like <b>{preview}</b></>}>
          <Input {...a11y("quotationNumberFormat", e("quotationNumberFormat"))} defaultValue={s.quotation_number_format} maxLength={60} />
        </Field>
        <Field label="Digits in the sequence" htmlFor="quotationSeqPadding" error={e("quotationSeqPadding")}>
          <Input {...a11y("quotationSeqPadding", e("quotationSeqPadding"))} type="number" min={1} max={8} defaultValue={s.quotation_seq_padding} />
        </Field>
        <Field label="Next number" htmlFor="nextQuotationNumber" error={e("nextQuotationNumber")} hint="Can only move forward, e.g. to continue from your old system.">
          <Input {...a11y("nextQuotationNumber", e("nextQuotationNumber"))} type="number" min={s.next_quotation_number} defaultValue={s.next_quotation_number} />
        </Field>
        <div className="sm:col-span-2">{check("allowManualNumbering", "Allow typing a quotation number by hand", s.allow_manual_numbering, "Automatic numbering skips any number already used.")}</div>
      </section>
      <section className="grid gap-4 sm:grid-cols-2">
        <h2 className="text-base font-semibold sm:col-span-2">Pricing and tax</h2>
        <Field label="Default validity (days)" htmlFor="defaultValidityDays" error={e("defaultValidityDays")}>
          <Input {...a11y("defaultValidityDays", e("defaultValidityDays"))} type="number" min={1} max={365} defaultValue={s.default_validity_days} />
        </Field>
        <Field label="Default GST rate for new products" htmlFor="defaultTaxRate" error={e("defaultTaxRate")}>
          <NativeSelect {...a11y("defaultTaxRate", e("defaultTaxRate"))} defaultValue={String(Number(s.default_tax_rate))}>
            {GST_RATES.map((g) => <option key={g} value={String(g)}>{g}%</option>)}
          </NativeSelect>
        </Field>
        <Field label="Minimum margin (%)" htmlFor="minimumMarginPercent" error={e("minimumMarginPercent")} hint="Quotations below this show a warning. Leave blank to turn off." optional>
          <Input {...a11y("minimumMarginPercent", e("minimumMarginPercent"))} defaultValue={s.minimum_margin_percent === null ? "" : String(Number(s.minimum_margin_percent))} inputMode="decimal" />
        </Field>
        <div className="grid content-start gap-3 pt-6">
          {check("pricesIncludeTax", "Catalogue prices include GST", s.prices_include_tax)}
          {check("roundOffTotal", "Round the grand total to the nearest rupee", s.round_off_total)}
        </div>
      </section>
      <section className="grid gap-4 sm:grid-cols-2">
        <h2 className="text-base font-semibold sm:col-span-2">Text and branding</h2>
        <Field label="Default terms and conditions" htmlFor="defaultTerms" className="sm:col-span-2" optional>
          <Textarea {...a11y("defaultTerms", e("defaultTerms"))} defaultValue={s.default_terms ?? ""} rows={5} maxLength={5000} />
        </Field>
        <Field label="Default payment terms" htmlFor="defaultPaymentTerms" className="sm:col-span-2" optional>
          <Textarea {...a11y("defaultPaymentTerms", e("defaultPaymentTerms"))} defaultValue={s.default_payment_terms ?? ""} rows={2} maxLength={2000} />
        </Field>
        <Field label="PDF accent colour" htmlFor="brandColor" error={e("brandColor")} hint={canBrand ? "Used for headings and the table header." : "Custom colours are part of the Professional plan."}>
          <div className="flex items-center gap-2">
            <input type="color" aria-label="Pick colour" defaultValue={s.brand_color} disabled={!canBrand} className="h-10 w-12 cursor-pointer rounded border border-line" onChange={(ev) => { const t = document.getElementById("brandColor") as HTMLInputElement; t.value = ev.target.value.toUpperCase(); }} />
            <Input {...a11y("brandColor", e("brandColor"))} defaultValue={s.brand_color} readOnly={!canBrand} className="font-mono" />
          </div>
        </Field>
        <Field label="Signature label" htmlFor="signatureLabel" error={e("signatureLabel")}>
          <Input {...a11y("signatureLabel", e("signatureLabel"))} defaultValue={s.signature_label} maxLength={80} />
        </Field>
      </section>
      <div><SubmitButton pendingLabel="Saving…">Save settings</SubmitButton></div>
    </form>
  );
}
