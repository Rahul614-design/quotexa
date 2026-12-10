"use server";

import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/lib/action-result";
import {
  LOGO_MAX_BYTES,
  addressSchema,
  businessDetailsSchema,
  categorySchema,
  initialProductsSchema,
  inviteManySchema,
} from "@/lib/validation/organization";
import type { OrgRole } from "@/lib/permissions";
import { createClient } from "@/server/db/server";
import { ACTIVE_ORG_COOKIE, authorize, getActiveMembership, getUser } from "@/server/auth/session";
import { fromDbError, UserFacingError } from "@/server/errors";
import { clientIp, rateLimit } from "@/server/rate-limit";
import { logActivity } from "@/server/services/activity";
import { createInvitation } from "@/server/services/invitations";
import { formToObject, runAction } from "./run";

const ORG_COOKIE_OPTIONS = { httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 };

/** Moves onboarding forward, never backwards. */
async function advanceOnboarding(organizationId: string, toStep: number) {
  const supabase = await createClient();
  const { data } = await supabase.from("organizations").select("onboarding_step").eq("id", organizationId).single();
  if (data && data.onboarding_step < toStep) {
    const { error } = await supabase.from("organizations").update({ onboarding_step: toStep }).eq("id", organizationId);
    if (error) throw fromDbError(error);
  }
}

async function requireOnboardingEditor() {
  const ctx = await authorize("org.update");
  return ctx;
}

// ---------------------------------------------------------------------------
// Step 1: business details (creates the organization on first save)
// ---------------------------------------------------------------------------
export async function saveBusinessDetails(_prev: FormState, formData: FormData) {
  return runAction(businessDetailsSchema, formToObject(formData), async (input) => {
    const user = await getUser();
    if (!user) throw new UserFacingError("Your session has expired. Please sign in again.", "unauthenticated");
    if (!user.emailVerified) throw new UserFacingError("Please verify your email address first.", "forbidden");

    const supabase = await createClient();
    let membership = await getActiveMembership();
    const creating = formData.get("mode") === "create" || !membership;

    let organizationId: string;
    if (creating) {
      await rateLimit("org:create", user.id, 5, 86400);
      const { data, error } = await supabase.rpc("create_organization", { p_name: input.name });
      if (error) throw fromDbError(error, "We couldn't create your organization.");
      organizationId = data as string;
      (await cookies()).set(ACTIVE_ORG_COOKIE, organizationId, ORG_COOKIE_OPTIONS);
      await logActivity({ organizationId, actorId: user.id, entityType: "organization", entityId: organizationId, action: "created", metadata: { name: input.name } });
    } else {
      const ctx = await requireOnboardingEditor();
      membership = ctx.membership;
      organizationId = membership.organizationId;
    }

    const { error } = await supabase
      .from("organizations")
      .update({ name: input.name, legal_name: input.legalName, email: input.email, phone: input.phone, website: input.website })
      .eq("id", organizationId);
    if (error) throw fromDbError(error);

    await advanceOnboarding(organizationId, 2);
    revalidatePath("/", "layout");
    if (formData.get("return") === "settings") return { ok: true as const, data: undefined, message: "Business details saved." };
    redirect("/onboarding?step=2");
  });
}

// ---------------------------------------------------------------------------
// Step 2: logo
// ---------------------------------------------------------------------------
function detectImageType(bytes: Uint8Array): "png" | "jpg" | "webp" | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "webp";
  return null;
}

export async function uploadLogo(_prev: FormState, formData: FormData) {
  return runAction(z.object({ intent: z.enum(["upload", "skip", "remove"]).default("upload"), return: z.string().optional() }), formToObject(formData), async (input) => {
    const { user, membership } = await requireOnboardingEditor();
    const supabase = await createClient();
    const orgId = membership.organizationId;

    if (input.intent === "upload") {
      const file = formData.get("logo");
      if (!(file instanceof File) || file.size === 0) throw new UserFacingError("Choose an image to upload.");
      if (file.size > LOGO_MAX_BYTES) throw new UserFacingError("The logo must be 2 MB or smaller.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      // Check the file's real content, not just its name or declared type.
      const kind = detectImageType(bytes);
      if (!kind) throw new UserFacingError("Upload a PNG, JPG or WebP image.");
      const contentType = kind === "jpg" ? "image/jpeg" : `image/${kind}`;
      const path = `${orgId}/logo/logo-${randomBytes(6).toString("hex")}.${kind}`;

      const { error: uploadError } = await supabase.storage.from("org-assets").upload(path, bytes, { contentType, upsert: false });
      if (uploadError) throw new UserFacingError(`Upload failed: ${uploadError.message}`);

      const { data: org } = await supabase.from("organizations").select("logo_path").eq("id", orgId).single();
      const { error } = await supabase.from("organizations").update({ logo_path: path }).eq("id", orgId);
      if (error) throw fromDbError(error);
      if (org?.logo_path) await supabase.storage.from("org-assets").remove([org.logo_path]);
      await logActivity({ organizationId: orgId, actorId: user.id, entityType: "organization", entityId: orgId, action: "logo_updated" });
    } else if (input.intent === "remove") {
      const { data: org } = await supabase.from("organizations").select("logo_path").eq("id", orgId).single();
      const { error } = await supabase.from("organizations").update({ logo_path: null }).eq("id", orgId);
      if (error) throw fromDbError(error);
      if (org?.logo_path) await supabase.storage.from("org-assets").remove([org.logo_path]);
    }

    await advanceOnboarding(orgId, 3);
    revalidatePath("/", "layout");
    if (input.return === "settings") return { ok: true as const, data: undefined, message: "Logo updated." };
    redirect("/onboarding?step=3");
  });
}

// ---------------------------------------------------------------------------
// Step 3: address and GST
// ---------------------------------------------------------------------------
export async function saveAddress(_prev: FormState, formData: FormData) {
  return runAction(addressSchema, formToObject(formData), async (input) => {
    const { membership } = await requireOnboardingEditor();
    const supabase = await createClient();
    const { INDIAN_STATES } = await import("@/lib/india");
    const { error } = await supabase
      .from("organizations")
      .update({
        address_line1: input.addressLine1,
        address_line2: input.addressLine2,
        city: input.city,
        state_code: input.stateCode,
        state: INDIAN_STATES.find((s) => s.code === input.stateCode)?.name ?? null,
        postal_code: input.postalCode,
        gstin: input.gstin,
        pan: input.pan,
      })
      .eq("id", membership.organizationId);
    if (error) throw fromDbError(error);
    await advanceOnboarding(membership.organizationId, 4);
    revalidatePath("/", "layout");
    if (formData.get("return") === "settings") return { ok: true as const, data: undefined, message: "Address and GST details saved." };
    redirect("/onboarding?step=4");
  });
}

// ---------------------------------------------------------------------------
// Step 4: business category
// ---------------------------------------------------------------------------
export async function saveCategory(_prev: FormState, formData: FormData) {
  return runAction(categorySchema, formToObject(formData), async (input) => {
    const { membership } = await requireOnboardingEditor();
    const supabase = await createClient();
    const { error } = await supabase
      .from("organizations")
      .update({ business_category: input.businessCategory })
      .eq("id", membership.organizationId);
    if (error) throw fromDbError(error);
    await advanceOnboarding(membership.organizationId, 5);
    redirect("/onboarding?step=5");
  });
}

// ---------------------------------------------------------------------------
// Step 5: initial products (optional)
// ---------------------------------------------------------------------------
const jsonField = <T extends z.ZodType>(schema: T) =>
  z.string().transform((s, ctx) => {
    try {
      return JSON.parse(s) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "Invalid data" });
      return z.NEVER;
    }
  }).pipe(schema);

export async function saveInitialProducts(_prev: FormState, formData: FormData) {
  const schema = z.object({ intent: z.enum(["save", "skip"]), payload: jsonField(initialProductsSchema).optional() });
  return runAction(schema, formToObject(formData), async (input) => {
    const { user, membership } = await authorize("catalogue.manage");
    const supabase = await createClient();
    if (input.intent === "save" && input.payload && input.payload.products.length > 0) {
      const rows = input.payload.products.map((p) => ({
        organization_id: membership.organizationId,
        name: p.name,
        unit: p.unit,
        selling_price: p.sellingPrice,
        tax_rate: p.taxRate,
        created_by: user.id,
      }));
      const { error } = await supabase.from("products").insert(rows);
      if (error) throw fromDbError(error, "We couldn't save the products.");
      await logActivity({ organizationId: membership.organizationId, actorId: user.id, entityType: "product", action: "bulk_created", metadata: { count: rows.length, source: "onboarding" } });
    }
    await advanceOnboarding(membership.organizationId, 6);
    redirect("/onboarding?step=6");
  });
}

// ---------------------------------------------------------------------------
// Step 6: invite team (optional)
// ---------------------------------------------------------------------------
export async function sendOnboardingInvites(_prev: FormState, formData: FormData) {
  const schema = z.object({ intent: z.enum(["send", "skip"]), payload: jsonField(inviteManySchema).optional() });
  return runAction(schema, formToObject(formData), async (input) => {
    const { user, membership } = await authorize("team.invite");
    if (input.intent === "send" && input.payload) {
      await rateLimit("invite:user", user.id, 50, 86400);
      const failures: string[] = [];
      for (const inv of input.payload.invites) {
        try {
          await createInvitation(
            { userId: user.id, fullName: user.fullName, organizationId: membership.organizationId, organizationName: membership.organizationName, role: membership.role },
            inv.email,
            inv.role as OrgRole,
          );
        } catch (err) {
          failures.push(`${inv.email}: ${err instanceof UserFacingError ? err.message : "could not be invited"}`);
          if (!(err instanceof UserFacingError)) console.error("[onboarding invite]", err);
        }
      }
      if (failures.length > 0) {
        return { ok: false as const, error: `Some invitations were not sent. ${failures.join(" ")}` };
      }
    }
    await advanceOnboarding(membership.organizationId, 7);
    redirect("/onboarding?step=7");
  });
}

// ---------------------------------------------------------------------------
// Step 7: finish
// ---------------------------------------------------------------------------
export async function completeOnboarding() {
  const { user, membership } = await authorize("org.update");
  const supabase = await createClient();
  const { data: org, error: readError } = await supabase
    .from("organizations")
    .select("name, address_line1, state_code, business_category")
    .eq("id", membership.organizationId)
    .single();
  if (readError) throw fromDbError(readError);
  // Steps 1, 3 and 4 are required; logo, products and invites are optional.
  if (!org.address_line1 || !org.state_code) redirect("/onboarding?step=3&missing=1");
  if (!org.business_category) redirect("/onboarding?step=4&missing=1");

  const { error } = await supabase
    .from("organizations")
    .update({ onboarding_completed_at: new Date().toISOString(), onboarding_step: 7 })
    .eq("id", membership.organizationId);
  if (error) throw fromDbError(error);
  await logActivity({ organizationId: membership.organizationId, actorId: user.id, entityType: "organization", entityId: membership.organizationId, action: "onboarding_completed" });
  revalidatePath("/", "layout");
  redirect("/dashboard?welcome=1");
}

// ---------------------------------------------------------------------------
// Organization switcher
// ---------------------------------------------------------------------------
export async function switchOrganization(formData: FormData) {
  const organizationId = z.uuid().parse(formData.get("organizationId"));
  const user = await getUser();
  if (!user) redirect("/login");
  const supabase = await createClient();
  // Membership is verified by RLS: the row is only visible to active members.
  const { data } = await supabase
    .from("organization_members")
    .select("organization_id")
    .eq("organization_id", organizationId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();
  if (!data) throw new UserFacingError("You don't have access to that organization.", "forbidden");
  (await cookies()).set(ACTIVE_ORG_COOKIE, organizationId, ORG_COOKIE_OPTIONS);
  await supabase.from("profiles").update({ default_organization_id: organizationId }).eq("id", user.id);
  revalidatePath("/", "layout");
  redirect("/dashboard");
}

/** Used by the "create another organization" link: clears the active org and opens step 1. */
export async function startNewOrganization() {
  await rateLimit("org:create-start", await clientIp(), 20, 3600);
  redirect("/onboarding?step=1&new=1");
}
