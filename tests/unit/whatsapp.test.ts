import { describe, expect, it } from "vitest";
import { cleanTemplateParam, isNewerStatus, portalTokenFromUrl, toWhatsAppNumber } from "@/lib/whatsapp";

describe("toWhatsAppNumber", () => {
  it("adds India's code to 10-digit mobiles", () => {
    expect(toWhatsAppNumber("98765 43210")).toBe("919876543210");
    expect(toWhatsAppNumber("098765-43210")).toBe("919876543210");
  });
  it("keeps international numbers", () => {
    expect(toWhatsAppNumber("+91 98765 43210")).toBe("919876543210");
    expect(toWhatsAppNumber("0091 9876543210")).toBe("919876543210");
    expect(toWhatsAppNumber("+971 50 123 4567")).toBe("971501234567");
  });
  it("rejects numbers that can't be a mobile", () => {
    expect(toWhatsAppNumber("")).toBeNull();
    expect(toWhatsAppNumber("12345")).toBeNull();
    expect(toWhatsAppNumber("0141 2345678")).toBe("911412345678"); // landline with STD code is still well formed
    expect(toWhatsAppNumber("2345678901")).toBeNull();
    expect(toWhatsAppNumber("+91 98765")).toBeNull();
  });
});

describe("template parameters", () => {
  it("are one line without long gaps", () => {
    expect(cleanTemplateParam("Line one\nline\ttwo     end")).toBe("Line one line two end");
    expect(cleanTemplateParam("   ")).toBe("-");
    expect(cleanTemplateParam("x".repeat(300)).length).toBe(200);
  });
});

describe("portal token", () => {
  it("is read from the customer link", () => {
    expect(portalTokenFromUrl("https://quotexa.in/q/AbC_12-x")).toBe("AbC_12-x");
    expect(portalTokenFromUrl("https://quotexa.in/quotations/1")).toBeNull();
  });
});

describe("delivery status", () => {
  it("only moves forward", () => {
    expect(isNewerStatus("accepted", "delivered")).toBe(true);
    expect(isNewerStatus("read", "delivered")).toBe(false);
    expect(isNewerStatus("delivered", "failed")).toBe(true);
    expect(isNewerStatus("sent", "unknown")).toBe(false);
  });
});

describe("webhook signature", async () => {
  const { createHmac } = await import("node:crypto");
  const { verifyWhatsAppSignature, whatsAppErrorMessage } = await import("@/server/integrations/whatsapp");
  const secret = "app_secret_test";
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
  const sig = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

  it("accepts Meta's signature and rejects tampering or a missing secret", () => {
    expect(verifyWhatsAppSignature(body, sig, secret)).toBe(true);
    expect(verifyWhatsAppSignature(`${body} `, sig, secret)).toBe(false);
    expect(verifyWhatsAppSignature(body, sig.replace("sha256=", ""), secret)).toBe(false);
    expect(verifyWhatsAppSignature(body, null, secret)).toBe(false);
    expect(verifyWhatsAppSignature(body, sig, undefined)).toBe(false);
  });

  it("explains common send errors in plain words", () => {
    expect(whatsAppErrorMessage(131026)).toMatch(/can't receive WhatsApp/);
    expect(whatsAppErrorMessage(undefined)).toMatch(/Share the link yourself/);
  });
});
