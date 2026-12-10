import { describe, expect, it } from "vitest";
import { isValidGstin } from "@/lib/india";
import { signInSchema, signUpSchema } from "@/lib/validation/auth";
import { addressSchema, initialProductSchema, inviteSchema } from "@/lib/validation/organization";

describe("GSTIN validation", () => {
  it("accepts real-format GSTINs with a correct check digit", () => {
    expect(isValidGstin("27AAPFU0939F1ZV")).toBe(true);
    expect(isValidGstin("29AAGCB7383J1Z4")).toBe(true);
    expect(isValidGstin(" 27aapfu0939f1zv ")).toBe(true);
  });
  it("rejects typos and bad formats", () => {
    expect(isValidGstin("27AAPFU0939F1ZX")).toBe(false); // wrong check digit
    expect(isValidGstin("27AAPFU0939F1Z")).toBe(false); // too short
    expect(isValidGstin("XXAAPFU0939F1ZV")).toBe(false);
  });
});

describe("auth validation", () => {
  it("requires a reasonably strong password and terms acceptance", () => {
    const base = { fullName: "Asha Rao", email: "Asha@Example.com", acceptTerms: "on" };
    expect(signUpSchema.safeParse({ ...base, password: "short1" }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...base, password: "longenough" }).success).toBe(false);
    expect(signUpSchema.safeParse({ ...base, password: "12345678" }).success).toBe(false);
    const ok = signUpSchema.safeParse({ ...base, password: "goodpass1" });
    expect(ok.success && ok.data.email).toBe("asha@example.com");
    expect(signUpSchema.safeParse({ ...base, acceptTerms: undefined, password: "goodpass1" }).success).toBe(false);
  });

  it("only allows same-site redirects after login (no open redirect)", () => {
    const parse = (next: string) => signInSchema.parse({ email: "a@b.co", password: "x", next }).next;
    expect(parse("/dashboard")).toBe("/dashboard");
    expect(parse("/invite/abc?x=1")).toBe("/invite/abc?x=1");
    expect(parse("//evil.com")).toBeNull();
    expect(parse("https://evil.com")).toBeNull();
    expect(parse("/\\evil.com")).toBeNull();
  });
});

describe("organization validation", () => {
  const address = { addressLine1: "12 MG Road", city: "Pune", stateCode: "27", postalCode: "411001" };
  it("requires the GSTIN state to match the business state", () => {
    expect(addressSchema.safeParse({ ...address, gstin: "27AAPFU0939F1ZV" }).success).toBe(true);
    const wrong = addressSchema.safeParse({ ...address, stateCode: "29", gstin: "27AAPFU0939F1ZV" });
    expect(wrong.success).toBe(false);
  });
  it("requires the PAN to match the PAN inside the GSTIN", () => {
    expect(addressSchema.safeParse({ ...address, gstin: "27AAPFU0939F1ZV", pan: "AAPFU0939F" }).success).toBe(true);
    expect(addressSchema.safeParse({ ...address, gstin: "27AAPFU0939F1ZV", pan: "ABCDE1234F" }).success).toBe(false);
  });
  it("stores empty optional fields as null", () => {
    const r = addressSchema.parse({ ...address, gstin: "", pan: "", addressLine2: "" });
    expect(r).toMatchObject({ gstin: null, pan: null, addressLine2: null });
  });
  it("keeps prices as exact decimal text", () => {
    expect(initialProductSchema.parse({ name: "Unit", unit: "nos", sellingPrice: "12500.50", taxRate: "18" }).sellingPrice).toBe("12500.50");
    expect(initialProductSchema.safeParse({ name: "Unit", unit: "nos", sellingPrice: "12.345", taxRate: "18" }).success).toBe(false);
    expect(initialProductSchema.safeParse({ name: "Unit", unit: "nos", sellingPrice: "-1", taxRate: "18" }).success).toBe(false);
    expect(initialProductSchema.safeParse({ name: "Unit", unit: "nos", sellingPrice: "10", taxRate: "17" }).success).toBe(false);
  });
  it("never accepts owner as an invitation role", () => {
    expect(inviteSchema.safeParse({ email: "a@b.co", role: "owner" }).success).toBe(false);
    expect(inviteSchema.safeParse({ email: "a@b.co", role: "manager" }).success).toBe(true);
  });
});
