import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { CustomerForm, type CustomerFormValues } from "@/features/customers/customer-form";
import { can } from "@/lib/permissions";
import { requireOrg } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { listActiveMembers } from "@/server/services/members";

export const metadata: Metadata = { title: "Edit customer" };

export default async function EditCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { membership } = await requireOrg();
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const supabase = await createClient();
  const { data } = await supabase
    .from("customers")
    .select("id, type, name, company_name, email, phone, gstin, notes, assigned_to, status, billing_address, shipping_address")
    .eq("id", id)
    .eq("organization_id", membership.organizationId)
    .maybeSingle();
  if (!data) notFound();
  const canAssign = can(membership.role, "customers.view_all");
  const members = canAssign ? await listActiveMembers(membership.organizationId) : [];
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={`Edit ${data.company_name || data.name}`} />
      <CustomerForm initial={data as CustomerFormValues} members={members} canAssign={canAssign} />
    </div>
  );
}
