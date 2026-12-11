"use client";


import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Field, FormMessage, SubmitButton, a11y, fieldError, useFormAction } from "@/components/forms/form-parts";
import { COMMON_UNITS, GST_RATES } from "@/lib/india";
import { createProduct, updateProduct } from "@/server/actions/products";
import { AttributesEditor } from "./attributes-editor";

export type ProductFormValues = {
  id?: string;
  kind: "product" | "service" | "charge";
  name: string;
  sku: string | null;
  description: string | null;
  unit: string;
  hsn_sac: string | null;
  category_id: string | null;
  cost_price: string | number;
  selling_price: string | number;
  tax_rate: string | number;
  is_active: boolean;
  is_optional: boolean;
  attributes: Record<string, string>;
};

export type CategoryOption = { id: string; label: string };

export function ProductForm({ initial, categories }: { initial?: ProductFormValues; categories: CategoryOption[] }) {
  const [state, action, , actionOnReset] = useFormAction(initial?.id ? updateProduct : createProduct, null);
  const err = (n: string) => fieldError(state, n);
  const units = Array.from(new Set([...(initial ? [initial.unit] : []), ...COMMON_UNITS]));
  return (
    <form action={action} onReset={actionOnReset} className="grid gap-6" noValidate>
      <FormMessage state={state} />
      {initial?.id && <input type="hidden" name="id" value={initial.id} />}
      <Card>
        <CardHeader><CardTitle>Details</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="name" error={err("name")} className="sm:col-span-2">
            <Input {...a11y("name", err("name"))} defaultValue={initial?.name ?? ""} required />
          </Field>
          <Field label="Type" htmlFor="kind">
            <NativeSelect {...a11y("kind")} defaultValue={initial?.kind ?? "product"}>
              <option value="product">Product</option>
              <option value="service">Service (e.g. design, installation)</option>
              <option value="charge">Additional charge (e.g. transport)</option>
            </NativeSelect>
          </Field>
          <Field label="Category" htmlFor="categoryId" optional>
            <NativeSelect {...a11y("categoryId")} defaultValue={initial?.category_id ?? ""}>
              <option value="">No category</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </NativeSelect>
          </Field>
          <Field label="SKU / product code" htmlFor="sku" error={err("sku")} optional>
            <Input {...a11y("sku", err("sku"))} defaultValue={initial?.sku ?? ""} />
          </Field>
          <Field label="HSN / SAC code" htmlFor="hsnSac" error={err("hsnSac")} optional>
            <Input {...a11y("hsnSac", err("hsnSac"))} defaultValue={initial?.hsn_sac ?? ""} inputMode="numeric" maxLength={8} />
          </Field>
          <Field label="Description" htmlFor="description" error={err("description")} optional className="sm:col-span-2" hint="Shown on quotations under the item name.">
            <Textarea {...a11y("description", err("description"))} defaultValue={initial?.description ?? ""} />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Pricing and tax</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-4">
          <Field label="Unit" htmlFor="unit" error={err("unit")}>
            <NativeSelect {...a11y("unit", err("unit"))} defaultValue={initial?.unit ?? "nos"}>
              {units.map((u) => <option key={u} value={u}>{u}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Selling price (₹)" htmlFor="sellingPrice" error={err("sellingPrice")}>
            <Input {...a11y("sellingPrice", err("sellingPrice"))} defaultValue={initial ? String(initial.selling_price) : ""} inputMode="decimal" className="tabular text-right" required />
          </Field>
          <Field label="Cost price (₹)" htmlFor="costPrice" error={err("costPrice")} optional hint="Used for profit and margin; never shown to customers.">
            <Input {...a11y("costPrice", err("costPrice"))} defaultValue={initial ? String(initial.cost_price) : ""} inputMode="decimal" className="tabular text-right" />
          </Field>
          <Field label="GST rate" htmlFor="taxRate" error={err("taxRate")}>
            <NativeSelect {...a11y("taxRate", err("taxRate"))} defaultValue={initial ? String(Number(initial.tax_rate)) : "18"}>
              {GST_RATES.map((g) => <option key={g} value={String(g)}>{g}%</option>)}
            </NativeSelect>
          </Field>
          <div className="flex flex-wrap gap-6 sm:col-span-4">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={initial?.is_active ?? true} className="size-4 accent-brand-600" /> Active (available for new quotations)</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isOptional" defaultChecked={initial?.is_optional ?? false} className="size-4 accent-brand-600" /> Optional add-on</label>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Attributes</CardTitle></CardHeader>
        <CardContent>
          <p className="mb-3 text-sm text-ink-muted">Describe the product the way your industry does: material, finish, size, wattage, brand.</p>
          <AttributesEditor initial={initial?.attributes} />
        </CardContent>
      </Card>

      <div className="flex justify-end"><SubmitButton pendingLabel="Saving…">{initial?.id ? "Save changes" : "Create product"}</SubmitButton></div>
    </form>
  );
}
