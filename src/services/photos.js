import { supabase } from "../api";
export const PHOTO_BUCKET = "caec-integrantes";
const stored = /^storage:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg)$/;
export function photoPath(photo) {
  return stored.exec(photo || "")?.[1] || null;
}
export function photoUrl(photo) {
  const path = photoPath(photo);
  if (path && supabase) return supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
  return /^\/integrantes\/[a-zA-Z0-9_.-]+$/.test(photo || "") ? photo : "";
}
export async function uploadPortrait(blob) {
  if (!supabase || blob.type !== "image/jpeg" || blob.size > 524288) throw Error("Fotografia fora do formato permitido.");
  const path = `${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: false, cacheControl: "60" });
  if (error) throw Error("Não foi possível enviar a fotografia: " + error.message);
  return `storage:${path}`;
}
export async function removePortraits(photos) {
  const paths = [...new Set(photos.map(photoPath).filter(Boolean))];
  if (!paths.length) return;
  const { error } = await supabase.storage.from(PHOTO_BUCKET).remove(paths);
  if (error) throw error;
}
export async function readPortrait(file) {
  if (!file || !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) throw Error("Escolha JPG, PNG ou WebP de até 10 MB.");
  const image = await createImageBitmap(file);
  if (image.width < 100 || image.height < 100 || image.width * image.height > 40000000) {
    image.close();
    throw Error("Use uma fotografia com pelo menos 100 × 100 pixels e até 40 megapixels.");
  }
  return image;
}
export async function cropPortrait(image, zoom = 1, x = 50, y = 50) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext("2d");
  const side = Math.min(image.width, image.height) / zoom;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 512, 512);
  ctx.drawImage(image, (image.width - side) * x / 100, (image.height - side) * y / 100, side, side, 0, 0, 512, 512);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  if (!blob || blob.size > 524288) throw Error("Não foi possível preparar a fotografia.");
  return blob;
}
