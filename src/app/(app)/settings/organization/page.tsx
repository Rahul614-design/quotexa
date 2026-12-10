import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AddressStep } from "@/features/onboarding/address-step";
import { BusinessDetailsStep } from "@/features/onboarding/business-details-step";
import { LogoStep } from "@/features/onboarding/logo-step";
import type { OnboardingOrg } from "@/features/onboarding/steps";
import { requirePagePermission } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { signedUrl } from "@/server/services/storage";

export const metadata: Metadata = { title: "Business profile" };

export default async function OrganizationSettingsPage() {
  const { membership } = await requirePagePermission("org.update");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("organizations")
    .select("id, name, legal_name, email, phone, website, logo_path, address_line1, address_line2, city, state_code, postal_code, gstin, pan, business_category, onboarding_step")
    .eq("id", membership.organizationId)
    .single();
  if (error) throw new Error(`Could not load organization: ${error.message}`);
  const org = { ...data, logo_url: await signedUrl("org-assets", data.logo_path) } as OnboardingOrg;

  return (
    <>
      <PageHeader title="Business profile" description="These details appear on your quotations and customer portal." />
      <div className="grid gap-6">
        <Card>
          <CardHeader><CardTitle>Business details</CardTitle></CardHeader>
          <CardContent><BusinessDetailsStep org={org} creating={false} returnTo="settings" /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Logo</CardTitle><CardDescription>PNG, JPG or WebP, up to 2 MB.</CardDescription></CardHeader>
          <CardContent><LogoStep currentUrl={org.logo_url} returnTo="settings" /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Address and GST</CardTitle></CardHeader>
          <CardContent><AddressStep org={org} returnTo="settings" /></CardContent>
        </Card>
      </div>
    </>
  );
}
