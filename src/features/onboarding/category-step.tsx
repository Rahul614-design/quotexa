"use client";


import { FormMessage, SubmitButton, fieldError, useFormAction } from "@/components/forms/form-parts";
import { BUSINESS_CATEGORIES } from "@/lib/india";
import { saveCategory } from "@/server/actions/organization";

export function CategoryStep({ current }: { current: string | null }) {
  const [state, action, , actionOnReset] = useFormAction(saveCategory, null);
  const error = fieldError(state, "businessCategory");
  return (
    <form action={action} onReset={actionOnReset} className="flex flex-col gap-4">
      <FormMessage state={state} />
      <fieldset aria-describedby={error ? "category-error" : undefined}>
        <legend className="sr-only">Business category</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {BUSINESS_CATEGORIES.map((c) => (
            <label key={c.value} className="flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-white px-3 py-3 text-sm hover:border-brand-500 has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50 has-[:checked]:text-navy-900">
              <input type="radio" name="businessCategory" value={c.value} defaultChecked={current === c.value} className="accent-brand-600" required />
              {c.label}
            </label>
          ))}
        </div>
      </fieldset>
      {error && <p id="category-error" className="text-xs text-red-600">{error}</p>}
      <p className="text-xs text-ink-subtle">We use this to suggest units and templates. You can sell anything regardless of category.</p>
      <div className="flex justify-end pt-2">
        <SubmitButton pendingLabel="Saving…">Save and continue</SubmitButton>
      </div>
    </form>
  );
}
