import "server-only";
import { UserFacingError } from "@/server/errors";

/** Detects the real image type from the file's first bytes (not its name or declared type). */
export function detectImageType(bytes: Uint8Array): "png" | "jpg" | "webp" | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "webp";
  return null;
}

/** Validates an uploaded image and returns its bytes and canonical type. */
export async function readImageUpload(file: FormDataEntryValue | null, maxBytes: number) {
  if (!(file instanceof File) || file.size === 0) throw new UserFacingError("Choose an image to upload.");
  if (file.size > maxBytes) throw new UserFacingError(`Images must be ${Math.round(maxBytes / 1024 / 1024)} MB or smaller.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = detectImageType(bytes);
  if (!kind) throw new UserFacingError("Upload a PNG, JPG or WebP image.");
  return { bytes, ext: kind, contentType: kind === "jpg" ? "image/jpeg" : `image/${kind}` };
}
