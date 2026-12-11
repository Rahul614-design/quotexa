"use client";

import { useRouter } from "next/navigation";
import { startNavProgress } from "@/components/motion/nav-progress";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2 } from "lucide-react";
import { Field } from "@/components/forms/form-parts";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, NativeSelect, Textarea } from "@/components/ui/input";
import { COMMON_UNITS, GST_RATES, INDIAN_STATES } from "@/lib/india";
import { formatINR, formatPercent } from "@/lib/money";
import type { PricingResult } from "@/lib/pricing/engine";
import { previewQuotation, saveQuotation } from "@/server/actions/quotations";

export type BuilderCustomer = { id: string; label: string; stateCode: string | null };
export type BuilderProduct = {
  id: string; name: string; sku: string | null; unit: string; price: string; taxRate: string; kind: string; isOptional: boolean;
  description: string | null; variants: { id: string; name: string; price: string | null }[];
};
export type BuilderMember = { id: string; name: string };

type Discount = "percent" | "fixed" | null;
type Item = {
  key: string; productId: string | null; variantId: string | null; name: string; description: string; unit: string; hsnSac: string;
  quantity: string; listPrice: string; taxRate: string; isOptional: boolean; discountType: Discount; discountValue: string; showDescription: boolean;
};
type Charge = { key: string; kind: "shipping" | "installation" | "packaging" | "other"; label: string; amount: string; taxRate: string };

export type BuilderInitial = {
  id?: string | null; lockVersion?: number | null; customerId?: string; ownerId?: string | null; title?: string; quoteDate: string; validUntil: string;
  placeOfSupply?: string | null; pricesIncludeTax: boolean; discountType?: Discount; discountValue?: string; terms?: string; paymentTerms?: string; notes?: string;
  internalNotes?: string; items?: (Omit<Item, "key" | "showDescription" | "listPrice" | "taxRate" | "hsnSac" | "description"> & { listPrice?: string; taxRate?: string; hsnSac?: string; description?: string })[];
  charges?: Omit<Charge, "key">[];
};

const CHARGE_LABELS: Record<Charge["kind"], string> = { shipping: "Delivery", installation: "Installation", packaging: "Packaging", other: "Other charge" };
let seq = 0;
const key = () => `k${++seq}`;

export function QuotationBuilder({
  initial, customers, products, members, canChooseOwner, allowManualNumber, number,
}: {
  initial: BuilderInitial; customers: BuilderCustomer[]; products: BuilderProduct[]; members: BuilderMember[];
  canChooseOwner: boolean; allowManualNumber: boolean; number?: string;
}) {
  const router = useRouter();
  const [customerId, setCustomerId] = useState(initial.customerId ?? "");
  const [customerFilter, setCustomerFilter] = useState("");
  const [ownerId, setOwnerId] = useState(initial.ownerId ?? "");
  const [title, setTitle] = useState(initial.title ?? "");
  const [manualNumber, setManualNumber] = useState("");
  const [quoteDate, setQuoteDate] = useState(initial.quoteDate);
  const [validUntil, setValidUntil] = useState(initial.validUntil);
  const [placeOfSupply, setPlaceOfSupply] = useState(initial.placeOfSupply ?? "");
  const [pricesIncludeTax, setPricesIncludeTax] = useState(initial.pricesIncludeTax);
  const [discountType, setDiscountType] = useState<Discount>(initial.discountType ?? null);
  const [discountValue, setDiscountValue] = useState(initial.discountValue ?? "");
  const [terms, setTerms] = useState(initial.terms ?? "");
  const [paymentTerms, setPaymentTerms] = useState(initial.paymentTerms ?? "");
  const [notes, setNotes] = useState(initial.notes ?? "");
  const [internalNotes, setInternalNotes] = useState(initial.internalNotes ?? "");
  const [items, setItems] = useState<Item[]>(() =>
    (initial.items ?? []).map((i) => ({
      ...i,
      listPrice: i.listPrice ?? "",
      taxRate: i.taxRate ?? products.find((p) => p.id === i.productId)?.taxRate ?? "18",
      hsnSac: i.hsnSac ?? "",
      description: i.description ?? "",
      key: key(),
      showDescription: !!i.description,
    })),
  );
  const [charges, setCharges] = useState<Charge[]>(() => (initial.charges ?? []).map((c) => ({ ...c, key: key() })));
  const [picker, setPicker] = useState("");
  const [preview, setPreview] = useState<{ result: PricingResult; isInterState: boolean } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[] | undefined>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [previewing, startPreview] = useTransition();
  const [saving, startSave] = useTransition();
  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const payload = useMemo(
    () => JSON.stringify({
      id: initial.id ?? null, lockVersion: initial.lockVersion ?? null, customerId, ownerId: ownerId || null, title, manualNumber: manualNumber || undefined,
      quoteDate, validUntil, placeOfSupply, pricesIncludeTax, discountType, discountValue,
      items: items.map((i) => ({
        productId: i.productId, variantId: i.variantId, name: i.name, description: i.description, unit: i.unit, hsnSac: i.hsnSac, quantity: i.quantity,
        isOptional: i.isOptional, discountType: i.discountType, discountValue: i.discountValue,
        ...(i.productId ? {} : { listPrice: i.listPrice, taxRate: i.taxRate }),
      })),
      charges: charges.map(({ kind, label, amount, taxRate }) => ({ kind, label, amount, taxRate })),
      terms, paymentTerms, notes, internalNotes,
    }),
    [initial.id, initial.lockVersion, customerId, ownerId, title, manualNumber, quoteDate, validUntil, placeOfSupply, pricesIncludeTax, discountType, discountValue, items, charges, terms, paymentTerms, notes, internalNotes],
  );

  // Live totals: the server prices the draft (nothing is saved) shortly after each change.
  const latest = useRef(0);
  useEffect(() => {
    if (!customerId || items.length === 0) return;
    const id = ++latest.current;
    const t = setTimeout(() => {
      startPreview(async () => {
        const r = await previewQuotation(payload);
        if (id !== latest.current) return;
        if (r.ok) {
          setPreview(r.data);
          setPreviewError(null);
        } else {
          setPreviewError(r.fieldErrors ? Object.entries(r.fieldErrors).map(([, v]) => v?.[0]).filter(Boolean)[0] ?? r.error : r.error);
        }
      });
    }, 450);
    return () => clearTimeout(t);
  }, [payload, customerId, items.length]);

  const update = (k: string, patch: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === k ? { ...x, ...patch } : x)));
  const move = (idx: number, dir: -1 | 1) => setItems((xs) => {
    const next = [...xs];
    const j = idx + dir;
    if (j < 0 || j >= next.length) return xs;
    [next[idx], next[j]] = [next[j], next[idx]];
    return next;
  });

  const addProduct = (value: string) => {
    if (!value) return;
    if (value === "__custom") {
      setItems((xs) => [...xs, { key: key(), productId: null, variantId: null, name: "", description: "", unit: "nos", hsnSac: "", quantity: "1", listPrice: "", taxRate: "18", isOptional: false, discountType: null, discountValue: "", showDescription: false }]);
    } else {
      const [pid, vid] = value.split(":");
      const p = productMap.get(pid);
      if (!p) return;
      const v = vid ? p.variants.find((x) => x.id === vid) : null;
      setItems((xs) => [...xs, {
        key: key(), productId: p.id, variantId: v?.id ?? null, name: v ? `${p.name} (${v.name})` : p.name, description: p.description ?? "", unit: p.unit, hsnSac: "",
        quantity: "1", listPrice: "", taxRate: p.taxRate, isOptional: p.isOptional, discountType: null, discountValue: "", showDescription: false,
      }]);
    }
    setPicker("");
  };

  const save = () => {
    setSaveError(null);
    setFieldErrors({});
    startSave(async () => {
      const r = await saveQuotation(payload);
      if (r.ok) {
        startNavProgress();
        router.push(`/quotations/${r.data.id}?saved=1`);
        router.refresh();
      } else {
        setSaveError(r.error);
        setFieldErrors(r.fieldErrors ?? {});
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  };

  const err = (path: string) => fieldErrors[path]?.[0];
  const filteredCustomers = customerFilter
    ? customers.filter((c) => c.label.toLowerCase().includes(customerFilter.toLowerCase()) || c.id === customerId)
    : customers;
  const r = preview?.result;
  const lineResult = (idx: number) => (r && r.lines.length === items.length ? r.lines[idx] : null);
  const priceOf = (i: Item) => {
    if (!i.productId) return null;
    const p = productMap.get(i.productId);
    const v = i.variantId ? p?.variants.find((x) => x.id === i.variantId) : null;
    return v?.price ?? p?.price ?? null;
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="grid min-w-0 gap-6">
        {saveError && <Alert tone="error">{saveError}</Alert>}

        <Card>
          <CardHeader><CardTitle>Customer and details</CardTitle></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field label="Customer" htmlFor="customerId" error={err("customerId")} className="sm:col-span-2" hint={customers.length === 0 ? "Add a customer first from the Customers page." : undefined}>
              <div className="flex flex-col gap-2 sm:flex-row">
                {customers.length > 12 && <Input placeholder="Filter customers…" value={customerFilter} onChange={(e) => setCustomerFilter(e.target.value)} className="sm:w-56" aria-label="Filter customers" />}
                <NativeSelect id="customerId" value={customerId} onChange={(e) => {
                  setCustomerId(e.target.value);
                  const c = customers.find((x) => x.id === e.target.value);
                  if (c?.stateCode && !initial.id) setPlaceOfSupply(c.stateCode);
                }} required className="flex-1">
                  <option value="">Choose a customer…</option>
                  {filteredCustomers.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </NativeSelect>
              </div>
            </Field>
            <Field label="Title" htmlFor="title" error={err("title")} className="sm:col-span-2">
              <Input id="title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Modular kitchen, 3BHK at Baner" maxLength={200} required />
            </Field>
            {!initial.id && allowManualNumber && (
              <Field label="Quotation number" htmlFor="manualNumber" optional hint="Leave blank to number it automatically." error={err("manualNumber")}>
                <Input id="manualNumber" value={manualNumber} onChange={(e) => setManualNumber(e.target.value)} maxLength={60} />
              </Field>
            )}
            {number && <div className="flex flex-col gap-1.5"><Label>Quotation number</Label><p className="h-10 content-center text-sm font-medium">{number}</p></div>}
            <Field label="Quotation date" htmlFor="quoteDate" error={err("quoteDate")}>
              <Input id="quoteDate" type="date" value={quoteDate} onChange={(e) => setQuoteDate(e.target.value)} required />
            </Field>
            <Field label="Valid until" htmlFor="validUntil" error={err("validUntil")}>
              <Input id="validUntil" type="date" value={validUntil} min={quoteDate} onChange={(e) => setValidUntil(e.target.value)} required />
            </Field>
            <Field label="Place of supply" htmlFor="placeOfSupply" hint={preview ? (preview.isInterState ? "Different state: IGST applies" : "Same state: CGST + SGST apply") : "Decides CGST + SGST or IGST"}>
              <NativeSelect id="placeOfSupply" value={placeOfSupply} onChange={(e) => setPlaceOfSupply(e.target.value)}>
                <option value="">Customer&rsquo;s state</option>
                {INDIAN_STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
              </NativeSelect>
            </Field>
            {canChooseOwner && (
              <Field label="Owner" htmlFor="ownerId">
                <NativeSelect id="ownerId" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
                  <option value="">Me</option>
                  {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </NativeSelect>
              </Field>
            )}
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={pricesIncludeTax} onChange={(e) => setPricesIncludeTax(e.target.checked)} className="size-4 accent-brand-600" />
              Prices include GST
            </label>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Items</CardTitle></CardHeader>
          <CardContent className="grid gap-4">
            {err("items") && <p className="text-sm text-red-600">{err("items")}</p>}
            {items.length === 0 && <p className="rounded-lg border border-dashed border-line py-8 text-center text-sm text-ink-muted">No items yet. Add products from your catalogue or a custom item below.</p>}
            <ol className="grid gap-3">
              {items.map((i, idx) => {
                const lr = lineResult(idx);
                const listed = priceOf(i);
                const e = (f: string) => err(`items.${idx}.${f}`);
                return (
                  <li key={i.key} className="rounded-lg border border-line p-3">
                    <div className="flex items-start gap-2">
                      <span className="mt-2.5 w-5 shrink-0 text-xs text-ink-subtle">{idx + 1}</span>
                      <div className="grid min-w-0 flex-1 gap-2">
                        <Input value={i.name} onChange={(ev) => update(i.key, { name: ev.target.value })} aria-label={`Item ${idx + 1} name`} placeholder="Item name" maxLength={200} />
                        {e("name") && <p className="text-xs text-red-600">{e("name")}</p>}
                        {i.showDescription ? (
                          <Textarea value={i.description} onChange={(ev) => update(i.key, { description: ev.target.value })} rows={2} aria-label={`Item ${idx + 1} description`} placeholder="Description, finish, dimensions…" />
                        ) : (
                          <button type="button" className="w-fit text-xs text-brand-600 hover:underline" onClick={() => update(i.key, { showDescription: true })}>+ Add description</button>
                        )}
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-[110px_120px_150px_1fr]">
                          <div>
                            <Label className="text-xs" htmlFor={`q-${i.key}`}>Qty ({i.unit})</Label>
                            <Input id={`q-${i.key}`} value={i.quantity} onChange={(ev) => update(i.key, { quantity: ev.target.value })} inputMode="decimal" className="tabular text-right" />
                            {e("quantity") && <p className="text-xs text-red-600">{e("quantity")}</p>}
                          </div>
                          {i.productId ? (
                            <div>
                              <Label className="text-xs">Unit price</Label>
                              <p className="tabular flex h-10 flex-col items-end justify-center whitespace-nowrap text-right text-sm leading-tight">
                                {lr && lr.unitPrice !== lr.listPrice ? (<><s className="text-xs text-ink-subtle">{formatINR(lr.listPrice)}</s><span>{formatINR(lr.unitPrice)}</span></>) : formatINR(lr?.listPrice ?? listed)}
                              </p>
                            </div>
                          ) : (
                            <div>
                              <Label className="text-xs" htmlFor={`p-${i.key}`}>Price (₹)</Label>
                              <Input id={`p-${i.key}`} value={i.listPrice} onChange={(ev) => update(i.key, { listPrice: ev.target.value })} inputMode="decimal" className="tabular text-right" />
                              {e("listPrice") && <p className="text-xs text-red-600">{e("listPrice")}</p>}
                            </div>
                          )}
                          <div>
                            <Label className="text-xs" htmlFor={`d-${i.key}`}>Discount</Label>
                            <div className="flex">
                              <Input id={`d-${i.key}`} value={i.discountValue} onChange={(ev) => update(i.key, { discountValue: ev.target.value, discountType: i.discountType ?? "percent" })} inputMode="decimal" className="tabular rounded-r-none text-right" placeholder="0" />
                              <NativeSelect aria-label="Discount type" value={i.discountType ?? "percent"} onChange={(ev) => update(i.key, { discountType: ev.target.value as Discount })} className="w-16 rounded-l-none border-l-0 px-2">
                                <option value="percent">%</option>
                                <option value="fixed">₹</option>
                              </NativeSelect>
                            </div>
                            {e("discountValue") && <p className="text-xs text-red-600">{e("discountValue")}</p>}
                          </div>
                          <div className="text-right">
                            <Label className="text-xs">Amount</Label>
                            <p className="tabular h-10 content-center whitespace-nowrap text-sm font-medium">{lr ? formatINR(lr.taxableAmount) : "—"}</p>
                          </div>
                        </div>
                        {!i.productId && (
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-[110px_120px_150px]">
                            <div>
                              <Label className="text-xs" htmlFor={`u-${i.key}`}>Unit</Label>
                              <NativeSelect id={`u-${i.key}`} value={i.unit} onChange={(ev) => update(i.key, { unit: ev.target.value })}>
                                {[...new Set([i.unit, ...COMMON_UNITS])].map((u) => <option key={u}>{u}</option>)}
                              </NativeSelect>
                            </div>
                            <div>
                              <Label className="text-xs" htmlFor={`t-${i.key}`}>GST %</Label>
                              <NativeSelect id={`t-${i.key}`} value={i.taxRate} onChange={(ev) => update(i.key, { taxRate: ev.target.value })}>
                                {GST_RATES.map((g) => <option key={g} value={String(g)}>{g}%</option>)}
                              </NativeSelect>
                            </div>
                            <div>
                              <Label className="text-xs" htmlFor={`h-${i.key}`}>HSN/SAC</Label>
                              <Input id={`h-${i.key}`} value={i.hsnSac} onChange={(ev) => update(i.key, { hsnSac: ev.target.value })} inputMode="numeric" maxLength={8} />
                            </div>
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
                          <label className="flex items-center gap-1.5"><input type="checkbox" checked={i.isOptional} onChange={(ev) => update(i.key, { isOptional: ev.target.checked })} className="accent-brand-600" />Optional (not in total)</label>
                          {i.productId && <span>GST {i.taxRate}%</span>}
                          {lr?.appliedRules.map((a) => <span key={a.id} className="rounded bg-brand-50 px-1.5 py-0.5 text-brand-700">{a.name}: −{formatINR(a.perUnit)}/unit</span>)}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col">
                        <Button type="button" size="icon" variant="ghost" aria-label="Move up" onClick={() => move(idx, -1)} disabled={idx === 0}><ArrowUp className="size-4" /></Button>
                        <Button type="button" size="icon" variant="ghost" aria-label="Move down" onClick={() => move(idx, 1)} disabled={idx === items.length - 1}><ArrowDown className="size-4" /></Button>
                        <Button type="button" size="icon" variant="ghost" aria-label="Remove item" onClick={() => setItems((xs) => xs.filter((x) => x.key !== i.key))}><Trash2 className="size-4 text-red-600" /></Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
            <NativeSelect value={picker} onChange={(e) => addProduct(e.target.value)} aria-label="Add an item">
              <option value="">+ Add an item…</option>
              <option value="__custom">Custom item (type name and price)</option>
              {products.map((p) => (
                <optgroup key={p.id} label={`${p.name}${p.sku ? ` · ${p.sku}` : ""}`}>
                  <option value={p.id}>{p.name} · {formatINR(p.price)}/{p.unit}</option>
                  {p.variants.map((v) => <option key={v.id} value={`${p.id}:${v.id}`}>{p.name} ({v.name}) · {formatINR(v.price ?? p.price)}</option>)}
                </optgroup>
              ))}
            </NativeSelect>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Discount and charges</CardTitle></CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-2 sm:grid-cols-[200px_1fr]">
              <Label htmlFor="qd" className="content-center">Discount on whole quotation</Label>
              <div className="flex max-w-xs">
                <Input id="qd" value={discountValue} onChange={(e) => { setDiscountValue(e.target.value); if (!discountType) setDiscountType("percent"); }} inputMode="decimal" className="tabular rounded-r-none text-right" placeholder="0" />
                <NativeSelect aria-label="Quotation discount type" value={discountType ?? "percent"} onChange={(e) => setDiscountType(e.target.value as Discount)} className="w-16 rounded-l-none border-l-0 px-2">
                  <option value="percent">%</option>
                  <option value="fixed">₹</option>
                </NativeSelect>
              </div>
              {err("discountValue") && <p className="text-xs text-red-600 sm:col-start-2">{err("discountValue")}</p>}
            </div>
            {charges.map((c, idx) => (
              <div key={c.key} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[140px_1fr_130px_100px_auto]">
                <div>
                  <Label className="text-xs" htmlFor={`ck-${c.key}`}>Type</Label>
                  <NativeSelect id={`ck-${c.key}`} value={c.kind} onChange={(e) => setCharges((xs) => xs.map((x) => (x.key === c.key ? { ...x, kind: e.target.value as Charge["kind"] } : x)))}>
                    {Object.entries(CHARGE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </NativeSelect>
                </div>
                <div>
                  <Label className="text-xs" htmlFor={`cl-${c.key}`}>Label</Label>
                  <Input id={`cl-${c.key}`} value={c.label} onChange={(e) => setCharges((xs) => xs.map((x) => (x.key === c.key ? { ...x, label: e.target.value } : x)))} maxLength={120} />
                </div>
                <div>
                  <Label className="text-xs" htmlFor={`ca-${c.key}`}>Amount (₹)</Label>
                  <Input id={`ca-${c.key}`} value={c.amount} onChange={(e) => setCharges((xs) => xs.map((x) => (x.key === c.key ? { ...x, amount: e.target.value } : x)))} inputMode="decimal" className="tabular text-right" />
                </div>
                <div>
                  <Label className="text-xs" htmlFor={`ct-${c.key}`}>GST %</Label>
                  <NativeSelect id={`ct-${c.key}`} value={c.taxRate} onChange={(e) => setCharges((xs) => xs.map((x) => (x.key === c.key ? { ...x, taxRate: e.target.value } : x)))}>
                    {GST_RATES.map((g) => <option key={g} value={String(g)}>{g}%</option>)}
                  </NativeSelect>
                </div>
                <Button type="button" size="icon" variant="ghost" aria-label="Remove charge" onClick={() => setCharges((xs) => xs.filter((x) => x.key !== c.key))}><Trash2 className="size-4 text-red-600" /></Button>
                {(err(`charges.${idx}.amount`) || err(`charges.${idx}.label`)) && <p className="col-span-full text-xs text-red-600">{err(`charges.${idx}.amount`) ?? err(`charges.${idx}.label`)}</p>}
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              {(["installation", "shipping", "packaging", "other"] as const).map((k) => (
                <Button key={k} type="button" size="sm" variant="secondary" onClick={() => setCharges((xs) => [...xs, { key: key(), kind: k, label: CHARGE_LABELS[k], amount: "", taxRate: "18" }])}>
                  <Plus className="size-3.5" aria-hidden />{CHARGE_LABELS[k]}
                </Button>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Terms and notes</CardTitle></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field label="Terms and conditions" htmlFor="terms" className="sm:col-span-2"><Textarea id="terms" value={terms} onChange={(e) => setTerms(e.target.value)} rows={4} maxLength={10000} /></Field>
            <Field label="Payment terms" htmlFor="paymentTerms"><Textarea id="paymentTerms" value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} rows={3} maxLength={4000} placeholder="e.g. 50% advance, balance on installation" /></Field>
            <Field label="Note to customer" htmlFor="notes" optional><Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={4000} /></Field>
            <Field label="Internal notes" htmlFor="internalNotes" optional hint="Only your team sees these." className="sm:col-span-2"><Textarea id="internalNotes" value={internalNotes} onChange={(e) => setInternalNotes(e.target.value)} rows={2} maxLength={4000} /></Field>
          </CardContent>
        </Card>
      </div>

      <aside className="lg:sticky lg:top-20 lg:self-start">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Summary</CardTitle>
            {previewing && <Loader2 className="size-4 animate-spin text-ink-subtle" aria-label="Updating totals" />}
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            {previewError && <p className="text-xs text-red-600">{previewError}</p>}
            {!r ? (
              <p className="text-ink-muted">Choose a customer and add items to see totals. Prices are calculated on the server from your catalogue.</p>
            ) : (
              <>
                <Row label="Items (list price)" value={formatINR(r.subtotal)} />
                {Number(r.ruleDiscountTotal) > 0 && <Row label="Pricing rules" value={`−${formatINR(r.ruleDiscountTotal)}`} />}
                {Number(r.lineDiscountTotal) > 0 && <Row label="Line discounts" value={`−${formatINR(r.lineDiscountTotal)}`} />}
                {Number(r.quoteDiscount) > 0 && <Row label="Quotation discount" value={`−${formatINR(r.quoteDiscount)}`} />}
                {Number(r.chargesTotal) > 0 && <Row label="Charges" value={formatINR(r.chargesTotal)} />}
                <Row label="Taxable value" value={formatINR(r.taxableTotal)} strong />
                {preview.isInterState ? <Row label="IGST" value={formatINR(r.igstTotal)} /> : (<><Row label="CGST" value={formatINR(r.cgstTotal)} /><Row label="SGST" value={formatINR(r.sgstTotal)} /></>)}
                {Number(r.roundOff) !== 0 && <Row label="Round off" value={formatINR(r.roundOff)} />}
                <div className="mt-1 flex justify-between border-t border-line pt-2 text-base font-semibold text-navy-900"><span>Grand total</span><span className="tabular">{formatINR(r.grandTotal)}</span></div>
                {Number(r.optionalTotal) > 0 && <Row label="Optional items (not included)" value={formatINR(r.optionalTotal)} />}
                <div className="mt-2 grid gap-1 rounded-md bg-canvas p-2 text-xs text-ink-muted">
                  <Row label="Total discount" value={formatPercent(r.effectiveDiscountPercent)} />
                  <Row label="Gross profit" value={formatINR(r.grossProfit)} />
                  <Row label="Margin" value={r.marginPercent === null ? "—" : formatPercent(r.marginPercent)} />
                </div>
                {r.warnings.map((w) => <p key={w} className="text-xs text-amber-700">{w}</p>)}
              </>
            )}
            <Button type="button" className="mt-3 w-full" onClick={save} disabled={saving || !customerId || items.length === 0}>
              {saving ? "Saving…" : initial.id ? "Save changes" : "Save draft"}
            </Button>
            <p className="text-xs text-ink-subtle">Saved as a draft. You can preview, download the PDF and send it next.</p>
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={strong ? "flex justify-between font-medium text-ink" : "flex justify-between"}>
      <span className="text-ink-muted">{label}</span>
      <span className="tabular">{value}</span>
    </div>
  );
}
