import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { ConfirmAction } from "@/components/forms/confirm-action";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ProductForm, type ProductFormValues } from "@/features/products/product-form";
import { ProductImages } from "@/features/products/product-media";
import { Variants, type Variant } from "@/features/products/variants";
import { formatINR, formatPercent } from "@/lib/money";
import { can } from "@/lib/permissions";
import { requireOrg } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { setProductArchived } from "@/server/actions/products";
import { categoryOptions } from "@/server/services/catalogue";
import { signedUrl } from "@/server/services/storage";

export const metadata: Metadata = { title: "Product" };

export default async function ProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  const [{ id }, { created }] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { membership } = await requireOrg();
  const supabase = await createClient();
  const { data: p } = await supabase.from("products").select("*").eq("id", id).eq("organization_id", membership.organizationId).maybeSingle();
  if (!p) notFound();
  const manage = can(membership.role, "catalogue.manage");

  const [{ data: variants }, { options }, images] = await Promise.all([
    supabase.from("product_variants").select("id, name, sku, selling_price, cost_price, attributes, deleted_at").eq("product_id", id).eq("organization_id", membership.organizationId).order("created_at"),
    categoryOptions(membership.organizationId),
    Promise.all((p.image_paths as string[]).map(async (path) => ({ path, url: await signedUrl("org-assets", path, 3600) }))),
  ]);

  if (!manage) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title={p.name} description={p.sku ?? undefined} />
        <Card>
          <CardContent>
            <dl className="grid grid-cols-[140px_1fr] gap-y-2 text-sm">
              <dt className="text-ink-muted">Price</dt><dd className="tabular">{formatINR(p.selling_price)} per {p.unit}</dd>
              <dt className="text-ink-muted">GST</dt><dd>{formatPercent(p.tax_rate, 2)}</dd>
              <dt className="text-ink-muted">Description</dt><dd className="whitespace-pre-wrap">{p.description ?? "—"}</dd>
            </dl>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title={p.name}
        description={p.deleted_at ? "Archived" : undefined}
        actions={
          <ConfirmAction
            action={setProductArchived as never}
            fields={{ id: p.id, archived: p.deleted_at ? "false" : "true" }}
            label={p.deleted_at ? "Restore" : "Archive"}
            title={p.deleted_at ? "Restore this product?" : "Archive this product?"}
            description={p.deleted_at ? "It will be available for new quotations again." : "It won't be offered in new quotations. Existing quotations are not affected."}
            confirmLabel={p.deleted_at ? "Restore" : "Archive"}
            confirmVariant={p.deleted_at ? "primary" : "danger"}
          />
        }
      />
      {created && <Alert tone="success" className="mb-6">Product created. Add images or variants below.</Alert>}
      <div className="grid gap-6">
        <ProductForm initial={p as ProductFormValues} categories={options} />
        <Card>
          <CardHeader><CardTitle>Images</CardTitle></CardHeader>
          <CardContent><ProductImages productId={p.id} images={images} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Variants</CardTitle></CardHeader>
          <CardContent><Variants productId={p.id} variants={(variants ?? []) as Variant[]} basePrice={String(p.selling_price)} /></CardContent>
        </Card>
      </div>
    </div>
  );
}
