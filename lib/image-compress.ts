// Browser-only. Shrinks photos before upload: Supabase's free plan has 1 GB of
// storage and phone photos are often 3-10 MB. GIFs (may be animated) and SVGs
// pass through unchanged, and so does anything that wouldn't get smaller.

const MAX_SIDE = 1600
const QUALITY = 0.82
const SKIP_TYPES = new Set(["image/gif", "image/svg+xml"])

function toBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, QUALITY))
}

export async function compressImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || SKIP_TYPES.has(file.type)) return file

  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" })
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement("canvas")
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()

    // WebP keeps transparency (club logos); browsers that can't encode it
    // return PNG, so fall back to JPEG only for images without an alpha channel.
    let blob = await toBlob(canvas, "image/webp")
    if (blob?.type !== "image/webp") {
      if (file.type === "image/png") return file
      blob = await toBlob(canvas, "image/jpeg")
    }
    if (!blob || blob.size >= file.size) return file

    const ext = blob.type === "image/webp" ? "webp" : "jpg"
    const name = `${file.name.replace(/\.[^.]+$/, "") || "imagen"}.${ext}`
    return new File([blob], name, { type: blob.type, lastModified: file.lastModified })
  } catch {
    // Undecodable in this browser (e.g. HEIC): upload as is.
    return file
  }
}
