"use client";

import { useState } from "react";
import { ImageUp } from "lucide-react";
import { FormMessage, SubmitButton, useFormAction } from "@/components/forms/form-parts";
import { uploadLogo } from "@/server/actions/organization";

export function LogoStep({ currentUrl, returnTo }: { currentUrl: string | null; returnTo?: "settings" }) {
  const [state, action, , actionOnReset] = useFormAction(uploadLogo, null);
  const [preview, setPreview] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setLocalError(null);
    if (!file) return setPreview(null);
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setLocalError("Choose a PNG, JPG or WebP image.");
      e.target.value = "";
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setLocalError("The logo must be 2 MB or smaller.");
      e.target.value = "";
      return;
    }
    setPreview(URL.createObjectURL(file));
  }

  const shown = preview ?? currentUrl;
  return (
    <form action={action} onReset={actionOnReset} className="flex flex-col gap-5">
      <FormMessage state={state} />
      {returnTo && <input type="hidden" name="return" value={returnTo} />}
      <label htmlFor="logo" className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-card border border-dashed border-line bg-canvas px-6 py-10 text-center hover:border-brand-500">
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element -- signed/blob URLs are not optimisable
          <img src={shown} alt="Logo preview" className="max-h-24 max-w-56 object-contain" />
        ) : (
          <ImageUp className="size-8 text-ink-subtle" aria-hidden />
        )}
        <span className="text-sm text-ink-muted">
          <span className="font-medium text-brand-600">Choose a file</span> · PNG, JPG or WebP, up to 2 MB
        </span>
        <input id="logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={onFile} />
      </label>
      {localError && <p className="text-sm text-red-600">{localError}</p>}
      <p className="text-xs text-ink-subtle">A wide logo on a transparent background looks best on quotations.</p>
      <div className="flex flex-wrap justify-end gap-2 pt-2">
        {!returnTo && (
          <SubmitButton name="intent" value="skip" variant="ghost" formNoValidate>
            {currentUrl ? "Keep current logo" : "Skip for now"}
          </SubmitButton>
        )}
        {returnTo && currentUrl && (
          <SubmitButton name="intent" value="remove" variant="secondary">Remove logo</SubmitButton>
        )}
        <SubmitButton name="intent" value="upload" disabled={!preview} pendingLabel="Uploading…">
          {returnTo ? "Upload logo" : "Upload and continue"}
        </SubmitButton>
      </div>
    </form>
  );
}
