import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { CategoriesManager } from "@/features/products/categories-manager";
import { requirePagePermission } from "@/server/auth/session";
import { categoryOptions } from "@/server/services/catalogue";

export const metadata: Metadata = { title: "Product categories" };

export default async function CategoriesPage() {
  const { membership } = await requirePagePermission("catalogue.manage");
  const { rows } = await categoryOptions(membership.organizationId);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Product categories" description="Two levels: categories and subcategories." />
      <Card><CardContent><CategoriesManager categories={rows} /></CardContent></Card>
    </div>
  );
}
