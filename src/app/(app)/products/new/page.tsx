import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { ProductForm } from "@/features/products/product-form";
import { requirePagePermission } from "@/server/auth/session";
import { categoryOptions } from "@/server/services/catalogue";

export const metadata: Metadata = { title: "New product" };

export default async function NewProductPage() {
  const { membership } = await requirePagePermission("catalogue.manage");
  const { options } = await categoryOptions(membership.organizationId);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="New product or service" description="You can add images and variants after saving." />
      <ProductForm categories={options} />
    </div>
  );
}
