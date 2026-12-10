import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { toPaise, verifyWebhookSignature } from "@/server/integrations/razorpay";
import { toCsv } from "@/server/services/reports";

describe("razorpay helpers", () => {
  const secret = "whsec_test";
  const body = JSON.stringify({ event: "payment_link.paid", payload: {} });
  const sig = createHmac("sha256", secret).update(body).digest("hex");

  it("accepts a correct signature and rejects tampering", () => {
    expect(verifyWebhookSignature(body, sig, secret)).toBe(true);
    expect(verifyWebhookSignature(body + " ", sig, secret)).toBe(false);
    expect(verifyWebhookSignature(body, sig, "other")).toBe(false);
    expect(verifyWebhookSignature(body, null, secret)).toBe(false);
    expect(verifyWebhookSignature(body, "abc", secret)).toBe(false);
    expect(verifyWebhookSignature(body, sig, undefined)).toBe(false);
  });

  it("converts rupees to paise without floating point errors", () => {
    expect(toPaise("1234.5")).toBe(123450);
    expect(toPaise("0.29")).toBe(29);
    expect(toPaise("100")).toBe(10000);
    expect(toPaise(19.99)).toBe(1999);
    expect(() => toPaise("1e3")).toThrow();
  });
});

describe("csv export", () => {
  it("quotes, escapes and blocks formula injection", () => {
    const csv = toCsv(["Name", "Amount"], [["Rao, Sons", "-500.00"], ['=HYPERLINK("x")', 1], ["Line\nbreak", null]]);
    expect(csv.startsWith("﻿Name,Amount\r\n")).toBe(true);
    expect(csv).toContain('"Rao, Sons",-500.00');
    expect(csv).toContain(`"'=HYPERLINK(""x"")",1`);
    expect(csv).toContain('"Line\nbreak",');
  });
});
