"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { FormMessage, SubmitButton, useFormAction } from "@/components/forms/form-parts";
import { COMMON_UNITS, GST_RATES } from "@/lib/india";
import { saveInitialProducts } from "@/server/actions/organization";

type Row = { key: number; name: string; unit: string; sellingPrice: string; taxRate: string };
const blank = (key: number): Row => ({ key, name: "", unit: "nos", sellingPrice: "", taxRate: "18" });

export function ProductsStep() {
  const [state, action, , actionOnReset] = useFormAction(saveInitialProducts, null);
  const [rows, setRows] = useState<Row[]>([blank(1), blank(2), blank(3)]);
  const filled = rows.filter((r) => r.name.trim() !== "" || r.sellingPrice.trim() !== "");
  const payload = JSON.stringify({ products: filled.map((r) => ({ name: r.name, unit: r.unit, sellingPrice: r.sellingPrice, taxRate: r.taxRate })) });

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const errorFor = (index: number, field: string) =>
    state && !state.ok ? state.fieldErrors?.[`payload.products.${index}.${field}`]?.[0] : undefined;

  return (
    <form action={action} onReset={actionOnReset} className="flex flex-col gap-4">
      <FormMessage state={state} />
      <input type="hidden" name="payload" value={payload} />
      <div className="hidden grid-cols-[1fr_110px_140px_100px_36px] gap-2 px-1 text-xs font-medium text-ink-muted sm:grid">
        <span>Product or service</span><span>Unit</span><span>Selling price (₹)</span><span>GST</span><span />
      </div>
      <div className="flex flex-col gap-3">
        {rows.map((r) => {
          const idx = filled.indexOf(r);
          return (
            <div key={r.key} className="grid grid-cols-2 gap-2 rounded-lg border border-line p-3 sm:grid-cols-[1fr_110px_140px_100px_36px] sm:border-0 sm:p-0">
              <div className="col-span-2 sm:col-span-1">
                <Input aria-label="Product name" placeholder="e.g. Modular kitchen base unit" value={r.name} onChange={(e) => update(r.key, { name: e.target.value })} aria-invalid={idx >= 0 && errorFor(idx, "name") ? true : undefined} />
                {idx >= 0 && errorFor(idx, "name") && <p className="mt-1 text-xs text-red-600">{errorFor(idx, "name")}</p>}
              </div>
              <NativeSelect aria-label="Unit" value={r.unit} onChange={(e) => update(r.key, { unit: e.target.value })}>
                {COMMON_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
              </NativeSelect>
              <div>
                <Input aria-label="Selling price in rupees" inputMode="decimal" placeholder="0.00" value={r.sellingPrice} onChange={(e) => update(r.key, { sellingPrice: e.target.value })} className="tabular text-right" aria-invalid={idx >= 0 && errorFor(idx, "sellingPrice") ? true : undefined} />
                {idx >= 0 && errorFor(idx, "sellingPrice") && <p className="mt-1 text-xs text-red-600">{errorFor(idx, "sellingPrice")}</p>}
              </div>
              <NativeSelect aria-label="GST rate" value={r.taxRate} onChange={(e) => update(r.key, { taxRate: e.target.value })}>
                {GST_RATES.map((g) => <option key={g} value={String(g)}>{g}%</option>)}
              </NativeSelect>
              <Button type="button" variant="ghost" size="icon" aria-label="Remove row" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} disabled={rows.length === 1}>
                <Trash2 />
              </Button>
            </div>
          );
        })}
      </div>
      {rows.length < 10 && (
        <Button type="button" variant="secondary" size="sm" className="self-start" onClick={() => setRows((rs) => [...rs, blank(Math.max(...rs.map((x) => x.key)) + 1)])}>
          <Plus /> Add another
        </Button>
      )}
      <p className="text-xs text-ink-subtle">You can add categories, images, variants and cost prices later in the product catalogue.</p>
      <div className="flex flex-wrap justify-end gap-2 pt-2">
        <SubmitButton name="intent" value="skip" variant="ghost">Skip for now</SubmitButton>
        <SubmitButton name="intent" value="save" disabled={filled.length === 0} pendingLabel="Saving…">
          Save {filled.length > 0 ? `${filled.length} ` : ""}and continue
        </SubmitButton>
      </div>
    </form>
  );
}
