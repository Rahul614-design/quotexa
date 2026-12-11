"use client";


import { ImagePlus, Trash2 } from "lucide-react";
import { FormMessage, SubmitButton, useFormAction } from "@/components/forms/form-parts";
import { removeProductImage, uploadProductImage } from "@/server/actions/products";

export function ProductImages({ productId, images }: { productId: string; images: { path: string; url: string | null }[] }) {
  const [state, upload, , uploadOnReset] = useFormAction(uploadProductImage, null);
  const [removeState, remove, , removeOnReset] = useFormAction(removeProductImage, null);
  return (
    <div className="flex flex-col gap-4">
      <FormMessage state={state ?? removeState} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {images.map((img) => (
          <div key={img.path} className="group relative aspect-square overflow-hidden rounded-lg border border-line bg-canvas">
            {img.url && (
              // eslint-disable-next-line @next/next/no-img-element -- signed URL
              <img src={img.url} alt="" className="size-full object-cover" />
            )}
            <form action={remove} onReset={removeOnReset} className="absolute right-1.5 top-1.5">
              <input type="hidden" name="productId" value={productId} />
              <input type="hidden" name="path" value={img.path} />
              <SubmitButton size="icon" variant="secondary" aria-label="Remove image" className="size-8 bg-white/90"><Trash2 /></SubmitButton>
            </form>
          </div>
        ))}
        {images.length < 10 && (
          <form action={upload} onReset={uploadOnReset} className="flex aspect-square flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line p-3 text-center">
            <input type="hidden" name="productId" value={productId} />
            <ImagePlus className="size-6 text-ink-subtle" aria-hidden />
            <input name="image" type="file" accept="image/png,image/jpeg,image/webp" aria-label="Choose image" className="w-full text-xs file:mr-2 file:rounded file:border-0 file:bg-canvas file:px-2 file:py-1" required />
            <SubmitButton size="sm" variant="secondary" pendingLabel="Uploading…">Upload</SubmitButton>
          </form>
        )}
      </div>
      <p className="text-xs text-ink-subtle">PNG, JPG or WebP, up to 5 MB each, 10 images per product.</p>
    </div>
  );
}
