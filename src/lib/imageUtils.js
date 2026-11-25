import i18n from "@/i18n";

// Photos are checked and resized in the browser (the Cloudflare Worker cannot
// process images); the Worker then verifies the bytes it receives.

export const MAX_AVATAR_BYTES   = 20 * 1024 * 1024; // 20 MB original — resized to 512 px before upload
export const MAX_LISTING_BYTES  = 20 * 1024 * 1024; // 20 MB original — resized in the browser before upload
export const MAX_CHAT_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB original — resized in the browser before upload

// Keep in sync with MAX_IMAGES_PER_LISTING in worker/routes/upload.js (also
// the images.max(5) rule in worker/routes/listings.js) — the client-side
// mirror used to cap selection before it ever reaches the server.
export const MAX_IMAGES_PER_LISTING = 5;

// File-picker filter: "image/*" lets Android show every photo (Google Photos,
// gallery apps); HEIC is listed explicitly for browsers that don't map it.
export const IMAGE_ACCEPT = "image/*,.heic,.heif";

const unsupported = () => new Error(i18n.t("img_unsupported"));

/**
 * What the file really is, from its first bytes — not from its name or the
 * type the browser reports (some Android apps send photos with no type at
 * all). Returns "jpeg" | "png" | "gif" | "webp" | "bmp" | "avif" | "heic" | null.
 */
export async function sniffImageType(file) {
  const b = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  const ascii = (from, to) => String.fromCharCode(...b.slice(from, to));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b[0] === 0x89 && ascii(1, 4) === "PNG") return "png";
  if (ascii(0, 4) === "GIF8") return "gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (ascii(0, 2) === "BM") return "bmp";
  if (ascii(4, 8) === "ftyp") {
    const brand = ascii(8, 12);
    if (brand === "avif" || brand === "avis") return "avif";
    if (/^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(brand)) return "heic";
  }
  return null;
}

async function canDecodeNatively(file) {
  if (typeof createImageBitmap !== "function") return false;
  try {
    const bmp = await createImageBitmap(file);
    bmp.close?.();
    return true;
  } catch {
    return false;
  }
}

/**
 * Validates a picked photo before resizing:
 *   - enforces the size limit,
 *   - checks the real file contents (so photos without a type still work and
 *     renamed non-images are refused),
 *   - HEIC/HEIF (iPhone): used as-is where the browser can read it (Safari),
 *     otherwise converted to JPEG (the ~1.3 MB converter loads only then).
 *
 * Returns a File for encodeUploadPair / encodeAvatar, or throws an Error whose
 * message is safe to show (already in the visitor's language).
 */
export async function prepareImageFile(file, { maxBytes = MAX_AVATAR_BYTES } = {}) {
  if (file.size > maxBytes) {
    const limitMB = Math.round(maxBytes / 1024 / 1024);
    throw new Error(i18n.t("img_too_big", { mb: limitMB }));
  }

  const kind = await sniffImageType(file);
  const looksHeic = kind === "heic" || /^image\/hei[cf]/.test(file.type) || /\.(heic|heif)$/i.test(file.name);

  if (looksHeic) {
    if (await canDecodeNatively(file)) return file;
    try {
      const { default: heic2any } = await import("heic2any");
      const result = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.85 });
      const blob = Array.isArray(result) ? result[0] : result;
      const newName = file.name.replace(/\.(heic|heif)$/i, ".jpg") || "photo.jpg";
      return new File([blob], newName, { type: "image/jpeg" });
    } catch {
      throw new Error(i18n.t("img_heic_failed"));
    }
  }

  if (!kind) throw unsupported();
  return file;
}

// ── Browser-side resizing ─────────────────────────────────────────────────────
// Same output as the old server's sharp pipeline: a full image (max 1600 px
// wide, quality 0.82) and a thumbnail (max 600 px wide, quality 0.75), WebP —
// or JPEG on browsers whose canvas can't encode WebP. The Worker verifies the
// bytes and these limits (worker/routes/upload.js); keep them in sync.
const FULL = { maxWidth: 1600, maxHeight: 4800, quality: 0.82 };
const THUMB = { maxWidth: 600, maxHeight: 1800, quality: 0.75 };
// Avatars: one small square-ish image (worker/routes/auth.js allows ≤ 1024 px).
const AVATAR = { maxWidth: 512, maxHeight: 512, quality: 0.85 };
const COVER = { maxWidth: 1500, maxHeight: 900, quality: 0.82 };

async function decodeImage(file) {
  if (typeof createImageBitmap === "function") {
    try {
      // "from-image" applies the EXIF orientation (phone photos).
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bmp, width: bmp.width, height: bmp.height, release: () => bmp.close?.() };
    } catch {
      /* fall back to <img> below */
    }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw unsupported();
  }
  return { source: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

async function encodeScaled(decoded, { maxWidth, maxHeight, quality }, type) {
  const scale = Math.min(1, maxWidth / decoded.width, maxHeight / decoded.height);
  const w = Math.max(1, Math.round(decoded.width * scale));
  const h = Math.max(1, Math.round(decoded.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  if (type === "image/jpeg") { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, w, h); } // JPEG has no transparency
  ctx.drawImage(decoded.source, 0, 0, w, h);
  const blob = await canvasToBlob(canvas, type, quality);
  canvas.width = canvas.height = 0; // free the bitmap memory early (iOS)
  return blob;
}

// WebP where the browser can encode it, otherwise JPEG (e.g. older Safari).
async function encodeBest(decoded, size) {
  const webp = await encodeScaled(decoded, size, "image/webp");
  if (webp && webp.type === "image/webp") return webp;
  const jpeg = await encodeScaled(decoded, size, "image/jpeg");
  if (jpeg && jpeg.type === "image/jpeg") return jpeg;
  throw new Error(i18n.t("img_process_failed"));
}

const asFile = (blob, base) => new File([blob], `${base}.${blob.type === "image/webp" ? "webp" : "jpg"}`, { type: blob.type });

/**
 * Turns a prepared photo (see prepareImageFile) into the { full, thumb } pair
 * the upload API expects. Throws an Error with a user-safe message.
 */
export async function encodeUploadPair(file) {
  const decoded = await decodeImage(file);
  try {
    if (!(decoded.width > 0 && decoded.height > 0)) throw unsupported();
    const full = await encodeBest(decoded, FULL);
    // The thumbnail must use the same format as the full image.
    const thumb = await encodeScaled(decoded, THUMB, full.type);
    if (!thumb || thumb.type !== full.type) throw new Error(i18n.t("img_process_failed"));
    return { full: asFile(full, "photo"), thumb: asFile(thumb, "thumb") };
  } finally {
    decoded.release();
  }
}

/** A prepared photo → one small avatar image (max 512 px). */
export async function encodeAvatar(file) {
  const decoded = await decodeImage(file);
  try {
    if (!(decoded.width > 0 && decoded.height > 0)) throw unsupported();
    return asFile(await encodeBest(decoded, AVATAR), "avatar");
  } finally {
    decoded.release();
  }
}

/** A prepared photo → one profile cover image (max 1500×900). */
export async function encodeCover(file) {
  const decoded = await decodeImage(file);
  try {
    if (!(decoded.width > 0 && decoded.height > 0)) throw unsupported();
    return asFile(await encodeBest(decoded, COVER), "cover");
  } finally {
    decoded.release();
  }
}

/**
 * Derives the thumbnail URL from a full image URL:
 *   /api/media/<key>.webp → /api/media/thumb-<key>.webp
 * Returns the input unchanged when it is empty.
 */
export function getThumbUrl(url) {
  if (!url) return url;
  return url.replace(/\/([^/]+)$/, "/thumb-$1");
}
