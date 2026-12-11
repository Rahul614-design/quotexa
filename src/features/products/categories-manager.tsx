"use client";

import { useState } from "react";
import { Input, NativeSelect } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { FormMessage, SubmitButton, fieldError, useFormAction } from "@/components/forms/form-parts";
import { archiveCategory, saveCategory } from "@/server/actions/products";

type Cat = { id: string; name: string; parent_id: string | null };

function RenameRow({ cat }: { cat: Cat }) {
  const [editing, setEditing] = useState(false);
  const [state, action, , actionOnReset] = useFormAction(async (prev: Parameters<typeof saveCategory>[0], fd: FormData) => {
    const res = await saveCategory(prev, fd);
    if (res?.ok) setEditing(false);
    return res;
  }, null);
  const [archState, archive, , archiveOnReset] = useFormAction(archiveCategory, null);
  if (editing) {
    return (
      <form action={action} onReset={actionOnReset} className="flex flex-1 items-center gap-2">
        <input type="hidden" name="id" value={cat.id} />
        <input type="hidden" name="parentId" value={cat.parent_id ?? ""} />
        <Input name="name" defaultValue={cat.name} aria-label="Category name" className="h-8" autoFocus />
        <SubmitButton size="sm">Save</SubmitButton>
        <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
        {state && !state.ok && <span className="text-xs text-red-600">{state.error}</span>}
      </form>
    );
  }
  return (
    <div className="flex flex-1 items-center gap-2">
      <span className="flex-1 text-sm">{cat.name}</span>
      <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Rename</Button>
      <form action={archive} onReset={archiveOnReset}>
        <input type="hidden" name="id" value={cat.id} />
        <SubmitButton size="sm" variant="ghost" className="text-red-600 hover:text-red-700">Archive</SubmitButton>
      </form>
      {archState && !archState.ok && <span className="text-xs text-red-600">{archState.error}</span>}
    </div>
  );
}

export function CategoriesManager({ categories }: { categories: Cat[] }) {
  const [state, action, , actionOnReset] = useFormAction(saveCategory, null);
  const parents = categories.filter((c) => !c.parent_id);
  return (
    <div className="grid gap-6">
      <form action={action} onReset={actionOnReset} className="grid gap-3 sm:grid-cols-[1fr_240px_auto] sm:items-start">
        <div>
          <Input name="name" placeholder="New category name, e.g. Kitchen cabinets" aria-label="Category name" aria-invalid={fieldError(state, "name") ? true : undefined} />
          {fieldError(state, "name") && <p className="mt-1 text-xs text-red-600">{fieldError(state, "name")}</p>}
        </div>
        <NativeSelect name="parentId" aria-label="Parent category" defaultValue="">
          <option value="">Top-level category</option>
          {parents.map((p) => <option key={p.id} value={p.id}>Subcategory of {p.name}</option>)}
        </NativeSelect>
        <SubmitButton pendingLabel="Adding…">Add category</SubmitButton>
        <FormMessage state={state} className="sm:col-span-3" />
      </form>
      {parents.length === 0 ? (
        <p className="text-sm text-ink-muted">No categories yet. Categories help you find products quickly and apply discounts to a whole group.</p>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {parents.map((p) => (
            <li key={p.id} className="px-4 py-2">
              <RenameRow cat={p} />
              {categories.filter((c) => c.parent_id === p.id).map((c) => (
                <div key={c.id} className="ml-6 border-l border-line pl-4"><RenameRow cat={c} /></div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
