import type { GalleryPhoto } from "@/features/explorer/types/property";
import type { CaptureFile } from "../types/propertyCreation";
import { assertSplat } from "../splat/plyToSplat";

async function postFile(file: Blob, name: string) {
  const body = new FormData();
  body.append("file", file, name);
  body.append("name", name);
  const response = await fetch("/api/media", { method: "POST", body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "The file could not be stored.");
  return data.url as string;
}

export function saveGeneratedFile(file: Blob, name: string) {
  return postFile(file, name);
}

function imageExtension(name: string) {
  const match = name.toLowerCase().match(/\.(png|jpe?g|webp|gif|heic|heif)$/);
  if (!match) return ".jpg";
  return match[1] === "jpeg" ? ".jpg" : `.${match[1]}`;
}

/** Photographs stay photographs: each image becomes a gallery entry, never geometry. */
export async function saveGallery(propertyId: string, files: CaptureFile[]): Promise<GalleryPhoto[]> {
  const images = files.filter((item) => item.file.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|heic|heif)$/i.test(item.file.name));
  const photos: GalleryPhoto[] = [];
  for (let index = 0; index < images.length; index += 1) {
    const item = images[index];
    const url = await postFile(item.file, `${propertyId}-photo-${index}${imageExtension(item.file.name)}`);
    photos.push({ id: item.id, url, caption: item.file.name });
  }
  return photos;
}

export async function saveSplatFile(propertyId: string, file: File) {
  const packed = assertSplat(await file.arrayBuffer(), file.name);
  return postFile(new Blob([packed], { type: "application/octet-stream" }), `${propertyId}.splat`);
}
