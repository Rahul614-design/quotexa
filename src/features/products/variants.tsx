"use client";

import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FormMessage, SubmitButton, fieldError, useFormAction } from "@/components/forms/form-parts";
import { formatINR } from "@/lib/money";
import { saveVariant, setVariantArchived } from "@/server/actions/products";
import { AttributesEditor } from "./attributes-editor";

export type Variant = { id: string; name: string; sku: string | null; selling_price: string | null; cost_price: string | null; attributes: Record<string, string>; deleted_at: string | null };

function VariantForm({ productId, variant, onDone }: { productId: string; variant?: Variant; onDone: () => void }) {
  const [state, action, , actionOnReset] = useFormAction(async (prev: Parameters<typeof saveVariant>[0], fd: FormData) => {
    const r = await saveVariant(prev, fd);
    if (r.ok) onDone();
    return r;
  }, null);
  const err = (n: string) => fieldError(state, n);
  return (
    <form action={action} onReset={actionOnReset} className="grid gap-3 rounded-lg border border-line bg-canvas/50 p-4">
      <FormMessage state={state} />
      <input type="hidden" name="productId" value={productId} />
      {variant && <input type="hidden" name="id" value={variant.id} />}
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Variant name" htmlFor={`v-name-${variant?.id ?? "new"}`} error={err("name")} className="sm:col-span-2">
          <Input id={`v-name-${variant?.id ?? "new"}`} name="name" defaultValue={variant?.name ?? ""} placeholder="e.g. 600 mm, Walnut" required />
        </Field>
        <Field label="Selling price (₹)" htmlFor={`v-sp-${variant?.id ?? "new"}`} error={err("sellingPrice")} hint="Blank = product price">
          <Input id={`v-sp-${variant?.id ?? "new"}`} name="sellingPrice" defaultValue={variant?.selling_price ?? ""} inputMode="decimal" className="tabular text-right" />
        </Field>
        <Field label="Cost price (₹)" htmlFor={`v-cp-${variant?.id ?? "new"}`} error={err("costPrice")}>
          <Input id={`v-cp-${variant?.id ?? "new"}`} name="costPrice" defaultValue={variant?.cost_price ?? ""} inputMode="decimal" className="tabular text-right" />
        </Field>
        <Field label="SKU" htmlFor={`v-sku-${variant?.id ?? "new"}`} optional className="sm:col-span-2">
          <Input id={`v-sku-${variant?.id ?? "new"}`} name="sku" defaultValue={variant?.sku ?? ""} />
        </Field>
      </div>
      <AttributesEditor initial={variant?.attributes} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
        <SubmitButton pendingLabel="Saving…">{variant ? "Save variant" : "Add variant"}</SubmitButton>
      </div>
    </form>
  );
}

function ArchiveVariant({ productId, variant }: { productId: string; variant: Variant }) {
  const [, action, , actionOnReset] = useFormAction(setVariantArchived, null);
  return (
    <form action={action} onReset={actionOnReset}>
      <input type="hidden" name="id" value={variant.id} />
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="archived" value={variant.deleted_at ? "false" : "true"} />
      <SubmitButton size="sm" variant="ghost">{variant.deleted_at ? "Restore" : "Remove"}</SubmitButton>
    </form>
  );
}

export function Variants({ productId, variants, basePrice }: { productId: string; variants: Variant[]; basePrice: string }) {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-3">
      {variants.length === 0 && editing !== "new" && <p className="text-sm text-ink-muted">No variants. Add one if this product comes in sizes, finishes or models with different prices.</p>}
      {variants.map((v) =>
        editing === v.id ? (
          <VariantForm key={v.id} productId={productId} variant={v} onDone={() => setEditing(null)} />
        ) : (
          <div key={v.id} className={`flex flex-wrap items-center gap-3 rounded-lg border border-line px-4 py-3 ${v.deleted_at ? "opacity-60" : ""}`}>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{v.name} {v.sku && <span className="font-normal text-ink-subtle">· {v.sku}</span>}</p>
              {Object.keys(v.attributes ?? {}).length > 0 && <p className="text-xs text-ink-muted">{Object.entries(v.attributes).map(([k, val]) => `${k}: ${val}`).join(" · ")}</p>}
            </div>
            <p className="tabular text-sm">{formatINR(v.selling_price ?? basePrice)}</p>
            {!v.deleted_at && <Button size="sm" variant="ghost" onClick={() => setEditing(v.id)}><Pencil /> Edit</Button>}
            <ArchiveVariant productId={productId} variant={v} />
          </div>
        ),
      )}
      {editing === "new" ? (
        <VariantForm productId={productId} onDone={() => setEditing(null)} />
      ) : (
        <Button variant="secondary" size="sm" className="self-start" onClick={() => setEditing("new")}><Plus /> Add variant</Button>
      )}
    </div>
  );
}
