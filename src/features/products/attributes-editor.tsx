"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Editable list of name/value pairs (e.g. Finish: Matte), submitted as JSON in a hidden field. */
export function AttributesEditor({ name = "attributes", initial }: { name?: string; initial?: Record<string, string> }) {
  const [rows, setRows] = useState(() => Object.entries(initial ?? {}).map(([key, value], i) => ({ id: i, key, value })));
  const nextId = () => (rows.length ? Math.max(...rows.map((r) => r.id)) + 1 : 0);
  return (
    <div className="flex flex-col gap-2">
      <input type="hidden" name={name} value={JSON.stringify(rows.map(({ key, value }) => ({ key, value })))} />
      {rows.map((r) => (
        <div key={r.id} className="grid grid-cols-[1fr_1fr_36px] gap-2">
          <Input aria-label="Attribute name" placeholder="e.g. Finish" value={r.key} onChange={(e) => setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, key: e.target.value } : x)))} />
          <Input aria-label="Attribute value" placeholder="e.g. Matte" value={r.value} onChange={(e) => setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, value: e.target.value } : x)))} />
          <Button type="button" variant="ghost" size="icon" aria-label="Remove attribute" onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))}><Trash2 /></Button>
        </div>
      ))}
      <Button type="button" variant="secondary" size="sm" className="self-start" onClick={() => setRows((rs) => [...rs, { id: nextId(), key: "", value: "" }])}>
        <Plus /> Add attribute
      </Button>
    </div>
  );
}
