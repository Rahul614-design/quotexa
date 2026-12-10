import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { CustomerForm } from "@/features/customers/customer-form";
import { can } from "@/lib/permissions";
import { requirePagePermission } from "@/server/auth/session";
import { listActiveMembers } from "@/server/services/members";

export const metadata: Metadata = { title: "New customer" };

export default async function NewCustomerPage() {
  const { membership } = await requirePagePermission("customers.create");
  const canAssign = can(membership.role, "customers.view_all");
  const members = canAssign ? await listActiveMembers(membership.organizationId) : [];
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="New customer" />
      <CustomerForm members={members} canAssign={canAssign} />
    </div>
  );
}
