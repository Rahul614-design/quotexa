"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/lib/action-result";
import { categorySchema, productSchema, variantSchema } from "@/lib/validation/product";
import { createClient } from "@/server/db/server";
import { authorize } from "@/server/auth/session";
import { fromDbError, UserFacingError } from "@/server/errors";
import { readImageUpload } from "@/server/files";
import { logActivity } from "@/server/services/activity";
import { formToObject, runAction } from "./run";

const MAX_IMAGES = 10;
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

async function assertCategory(organizationId: string, categoryId: string | null) {
  if (!categoryId) return;
  const supabase = await createClient();
  const { data } = await supabase.from("product_categories").select("id").eq("id", categoryId).eq("organization_id", organizationId).is("deleted_at", null).maybeSingle();
  if (!data) throw new UserFacingError("Choose a valid category.");
}

async function enforceProductLimit(organizationId: string) {
  const supabase = await createClient();
  const [{ data: limit }, { count }] = await Promise.all([
    supabase.rpc("org_plan_limit", { p_org: organizationId, p_key: "max_products" }),
    supabase.from("products").select("id", { count: "exact", head: true }).eq("organization_id", organizationId).is("deleted_at", null),
  ]);
  if (typeof limit === "number" && (count ?? 0) >= limit) {
    throw new UserFacingError(`Your plan allows ${limit} products. Archive unused products or upgrade your plan.`, "plan_limit");
  }
}

const productRow = (input: z.infer<typeof productSchema>) => ({
  kind: input.kind,
  name: input.name,
  sku: input.sku,
  description: input.description,
  unit: input.unit,
  hsn_sac: input.hsnSac,
  category_id: input.categoryId,
  cost_price: input.costPrice ?? "0",
  selling_price: input.sellingPrice,
  tax_rate: input.taxRate,
  is_active: input.isActive,
  is_optional: input.isOptional,
  attributes: input.attributes,
});

export async function createProduct(_prev: FormState, formData: FormData) {
  return runAction(productSchema, formToObject(formData), async (input) => {
    const { user, membership } = await authorize("catalogue.manage");
    await assertCategory(membership.organizationId, input.categoryId);
    await enforceProductLimit(membership.organizationId);
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("products")
      .insert({ ...productRow(input), organization_id: membership.organizationId, created_by: user.id })
      .select("id")
      .single();
    if (error) {
      if (error.code === "23505") throw new UserFacingError("Another product already uses this SKU.", "conflict");
      throw fromDbError(error, "We couldn't save the product.");
    }
    await logActivity({ organizationId: membership.organizationId, actorId: user.id, entityType: "product", entityId: data.id, action: "created", metadata: { name: input.name } });
    revalidatePath("/products");
    redirect(`/products/${data.id}?created=1`);
  });
}

export async function updateProduct(_prev: FormState, formData: FormData) {
  const schema = z.object({ id: z.uuid() }).and(productSchema);
  return runAction(schema, formToObject(formData), async (input) => {
    const { user, membership } = await authorize("catalogue.manage");
    await assertCategory(membership.organizationId, input.categoryId);
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("products")
      .update(productRow(input))
      .eq("id", input.id)
      .eq("organization_id", membership.organizationId)
      .select("id")
      .maybeSingle();
    if (error) {
      if (error.code === "23505") throw new UserFacingError("Another product already uses this SKU.", "conflict");
      throw fromDbError(error, "We couldn't save the product.");
    }
    if (!data) throw new UserFacingError("Product not found.", "not_found");
    await logActivity({ organizationId: membership.organizationId, actorId: user.id, entityType: "product", entityId: input.id, action: "updated" });
    revalidatePath("/products");
    revalidatePath(`/products/${input.id}`);
    return { ok: true as const, data: undefined, message: "Product saved. Existing quotations keep the prices they were created with." };
  });
}

export async function setProductArchived(_prev: FormState, formData: FormData) {
  const schema = z.object({ id: z.uuid(), archived: z.enum(["true", "false"]) });
  return runAction(schema, formToObject(formData), async ({ id, archived }) => {
    const { user, membership } = await authorize("catalogue.manage");
    if (archived === "false") await enforceProductLimit(membership.organizationId);
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("products")
      .update({ deleted_at: archived === "true" ? new Date().toISOString() : null })
      .eq("id", id)
      .eq("organization_id", membership.organizationId)
      .select("id")
      .maybeSingle();
    if (error) throw fromDbError(error);
    if (!data) throw new UserFacingError("Product not found.", "not_found");
    await logActivity({ organizationId: membership.organizationId, actorId: user.id, entityType: "product", entityId: id, action: archived === "true" ? "archived" : "restored" });
    revalidatePath("/products");
    revalidatePath(`/products/${id}`);
    return { ok: true as const, data: undefined, message: archived === "true" ? "Product archived." : "Product restored." };
  });
}

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------
export async function uploadProductImage(_prev: FormState, formData: FormData) {
  return runAction(z.object({ productId: z.uuid() }), formToObject(formData), async ({ productId }) => {
    const { membership } = await authorize("catalogue.manage");
    const supabase = await createClient();
    const { data: product } = await supabase.from("products").select("id, image_paths").eq("id", productId).eq("organization_id", membership.organizationId).maybeSingle();
    if (!product) throw new UserFacingError("Product not found.", "not_found");
    if ((product.image_paths ?? []).length >= MAX_IMAGES) throw new UserFacingError(`A product can have up to ${MAX_IMAGES} images.`);

    const { bytes, ext, contentType } = await readImageUpload(formData.get("image"), IMAGE_MAX_BYTES);
    const path = `${membership.organizationId}/products/${productId}-${randomBytes(6).toString("hex")}.${ext}`;
    const { error: upErr } = await supabase.storage.from("org-assets").upload(path, bytes, { contentType, upsert: false });
    if (upErr) throw new UserFacingError(`Upload failed: ${upErr.message}`);
    const { error } = await supabase.from("products").update({ image_paths: [...(product.image_paths ?? []), path] }).eq("id", productId);
    if (error) {
      await supabase.storage.from("org-assets").remove([path]);
      throw fromDbError(error);
    }
    revalidatePath(`/products/${productId}`);
    return { ok: true as const, data: undefined, message: "Image added." };
  });
}

export async function removeProductImage(_prev: FormState, formData: FormData) {
  const schema = z.object({ productId: z.uuid(), path: z.string().min(1).max(300) });
  return runAction(schema, formToObject(formData), async ({ productId, path }) => {
    const { membership } = await authorize("catalogue.manage");
    const supabase = await createClient();
    const { data: product } = await supabase.from("products").select("id, image_paths").eq("id", productId).eq("organization_id", membership.organizationId).maybeSingle();
    if (!product) throw new UserFacingError("Product not found.", "not_found");
    if (!(product.image_paths ?? []).includes(path)) throw new UserFacingError("Image not found.", "not_found");
    const { error } = await supabase.from("products").update({ image_paths: product.image_paths.filter((p: string) => p !== path) }).eq("id", productId);
    if (error) throw fromDbError(error);
    await supabase.storage.from("org-assets").remove([path]);
    revalidatePath(`/products/${productId}`);
    return { ok: true as const, data: undefined, message: "Image removed." };
  });
}

// ---------------------------------------------------------------------------
// Variants
// ---------------------------------------------------------------------------
export async function saveVariant(_prev: FormState, formData: FormData) {
  return runAction(variantSchema, formToObject(formData), async (input) => {
    const { membership } = await authorize("catalogue.manage");
    const supabase = await createClient();
    const { data: product } = await supabase.from("products").select("id").eq("id", input.productId).eq("organization_id", membership.organizationId).maybeSingle();
    if (!product) throw new UserFacingError("Product not found.", "not_found");
    const row = { name: input.name, sku: input.sku, selling_price: input.sellingPrice, cost_price: input.costPrice, attributes: input.attributes };
    const { error } = input.id
      ? await supabase.from("product_variants").update(row).eq("id", input.id).eq("product_id", input.productId).eq("organization_id", membership.organizationId)
      : await supabase.from("product_variants").insert({ ...row, product_id: input.productId, organization_id: membership.organizationId });
    if (error) throw fromDbError(error, "We couldn't save the variant.");
    revalidatePath(`/products/${input.productId}`);
    return { ok: true as const, data: undefined, message: input.id ? "Variant updated." : "Variant added." };
  });
}

export async function setVariantArchived(_prev: FormState, formData: FormData) {
  const schema = z.object({ id: z.uuid(), productId: z.uuid(), archived: z.enum(["true", "false"]) });
  return runAction(schema, formToObject(formData), async ({ id, productId, archived }) => {
    const { membership } = await authorize("catalogue.manage");
    const supabase = await createClient();
    const { error } = await supabase
      .from("product_variants")
      .update({ deleted_at: archived === "true" ? new Date().toISOString() : null, is_active: archived !== "true" })
      .eq("id", id)
      .eq("organization_id", membership.organizationId);
    if (error) throw fromDbError(error);
    revalidatePath(`/products/${productId}`);
    return { ok: true as const, data: undefined, message: archived === "true" ? "Variant removed." : "Variant restored." };
  });
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------
export async function saveCategory(_prev: FormState, formData: FormData) {
  return runAction(categorySchema, formToObject(formData), async (input) => {
    const { membership } = await authorize("catalogue.manage");
    const supabase = await createClient();
    if (input.parentId) {
      if (input.parentId === input.id) throw new UserFacingError("A category can't be its own parent.");
      const { data: parent } = await supabase.from("product_categories").select("id, parent_id").eq("id", input.parentId).eq("organization_id", membership.organizationId).is("deleted_at", null).maybeSingle();
      if (!parent) throw new UserFacingError("Choose a valid parent category.");
      // Two levels only: category and subcategory.
      if (parent.parent_id) throw new UserFacingError("Subcategories can't have their own subcategories.");
    }
    const row = { name: input.name, parent_id: input.parentId };
    const { error } = input.id
      ? await supabase.from("product_categories").update(row).eq("id", input.id).eq("organization_id", membership.organizationId)
      : await supabase.from("product_categories").insert({ ...row, organization_id: membership.organizationId });
    if (error) throw fromDbError(error, "We couldn't save the category.");
    revalidatePath("/products/categories");
    revalidatePath("/products");
    return { ok: true as const, data: undefined, message: input.id ? "Category renamed." : "Category added." };
  });
}

export async function archiveCategory(_prev: FormState, formData: FormData) {
  return runAction(z.object({ id: z.uuid() }), formToObject(formData), async ({ id }) => {
    const { membership } = await authorize("catalogue.manage");
    const supabase = await createClient();
    const now = new Date().toISOString();
    // Archive the category and its subcategories; products keep working and simply lose the category.
    const { error } = await supabase
      .from("product_categories")
      .update({ deleted_at: now })
      .eq("organization_id", membership.organizationId)
      .or(`id.eq.${id},parent_id.eq.${id}`);
    if (error) throw fromDbError(error);
    revalidatePath("/products/categories");
    return { ok: true as const, data: undefined, message: "Category archived." };
  });
}
