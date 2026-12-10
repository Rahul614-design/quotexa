import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Quotexa", template: "%s · Quotexa" },
  description: "Quotations to conversions. All in one place.",
};

export const viewport: Viewport = { themeColor: "#0B1B3F" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-IN">
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
