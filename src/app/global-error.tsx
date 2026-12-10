"use client";

export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en-IN">
      <body style={{ fontFamily: "system-ui, sans-serif", display: "grid", placeItems: "center", minHeight: "100dvh", margin: 0 }}>
        <div style={{ textAlign: "center" }}>
          <h1 style={{ fontSize: 20, color: "#0B1B3F" }}>Something went wrong</h1>
          <button onClick={reset} style={{ marginTop: 12, padding: "8px 16px", background: "#2563EB", color: "#fff", border: 0, borderRadius: 8 }}>Try again</button>
        </div>
      </body>
    </html>
  );
}
