import i18n from "@/i18n";

/** MIME types the backend and all major browsers can display. */
const SUPPORTED_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/bmp",
]);

const HEIC_TYPES = new Set(["image/heic", "image/heif"]);

export const MAX_AVATAR_BYTES   = 5  * 1024 * 1024; // 5 MB  — for avatars
export const MAX_LISTING_BYTES  = 20 * 1024 * 1024; // 20 MB original — resized in the browser before upload
export const MAX_CHAT_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB original — resized in the browser before upload

// Keep in sync with MAX_IMAGES_PER_LISTING in worker/routes/upload.js (also
// the images.max(5) rule in worker/routes/listings.js) — the client-side
// mirror used to cap selection before it ever reaches the server.
export const MAX_IMAGES_PER_LISTING = 5;

export const FORMAT_ERROR =
  "Unsupported image format. Please upload a JPG, PNG, WEBP, AVIF, or GIF image.";

/**
 * Validates and prepares an image file for upload:
 *   - Enforces the supplied size limit.
 *   - Converts HEIC/HEIF (iPhone photos) to JPEG automatically.
 *   - Rejects unsupported formats with a user-friendly message.
 *
 * The upload functions in api.js then resize and re-encode it in the browser
 * (encodeUploadPair), so the file just needs to be decodable.
 *
 * Returns a File ready to pass to api.upload.*(), or throws an Error
 * with a message safe to show directly to the user.
 */
export async function prepareImageFile(file, { maxBytes = MAX_AVATAR_BYTES } = {}) {
  if (file.size > maxBytes) {
    const limitMB = Math.round(maxBytes / 1024 / 1024);
    throw new Error(i18n.t("img_too_big", { mb: limitMB }));
  }

  const isHeic =
    HEIC_TYPES.has(file.type) || /\.(heic|heif)$/i.test(file.name);

  if (isHeic) {
    try {
      // Loaded only when an iPhone HEIC photo is picked: the converter is
      // ~1.3 MB and most visitors never need it.
      const { default: heic2any } = await import("heic2any");
      const result = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.85 });
      const blob = Array.isArray(result) ? result[0] : result;
      const newName = file.name.replace(/\.(heic|heif)$/i, ".jpg") || "photo.jpg";
      return new File([blob], newName, { type: "image/jpeg" });
    } catch {
      throw new Error(
        "Could not convert HEIC image. Please convert it to JPG or PNG first and try again."
      );
    }
  }

  if (!SUPPORTED_TYPES.has(file.type)) {
    throw new Error(FORMAT_ERROR);
  }

  return file;
}

// ── Browser-side resizing (the Cloudflare Worker cannot process images) ──────
// Same output as the old server's sharp pipeline: a full image (max 1600 px
// wide, quality 0.82) and a thumbnail (max 600 px wide, quality 0.75), WebP —
// or JPEG on browsers whose canvas can't encode WebP. The Worker verifies the
// bytes and these limits (worker/routes/upload.js); keep them in sync.
const FULL = { maxWidth: 1600, maxHeight: 4800, quality: 0.82 };
const THUMB = { maxWidth: 600, maxHeight: 1800, quality: 0.75 };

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
    throw new Error(FORMAT_ERROR);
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

/**
 * Turns a prepared photo (see prepareImageFile) into the { full, thumb } pair
 * the upload API expects. Throws an Error with a user-safe message.
 */
export async function encodeUploadPair(file) {
  const decoded = await decodeImage(file);
  try {
    if (!(decoded.width > 0 && decoded.height > 0)) throw new Error(FORMAT_ERROR);
    let type = "image/webp";
    let full = await encodeScaled(decoded, FULL, type);
    if (!full || full.type !== "image/webp") {
      type = "image/jpeg"; // e.g. older Safari: canvas can't encode WebP
      full = await encodeScaled(decoded, FULL, type);
    }
    const thumb = await encodeScaled(decoded, THUMB, type);
    if (!full || !thumb || full.type !== type || thumb.type !== type) throw new Error(i18n.t("img_process_failed"));
    const ext = type === "image/webp" ? "webp" : "jpg";
    return {
      full: new File([full], `photo.${ext}`, { type }),
      thumb: new File([thumb], `thumb.${ext}`, { type }),
    };
  } finally {
    decoded.release();
  }
}

/**
 * Derives the thumbnail URL from a full image URL.
 *
 * The server stores two WebP versions for every upload:
 *   full  → /api/media/<key>.webp          (max 1600 px wide)
 *   thumb → /api/media/thumb-<key>.webp    (max 600 px wide)
 *
 * The thumb key is simply "thumb-" prepended to the filename, so we can
 * reconstruct it from the full URL without an extra DB column.
 *
 * Works for both R2 URLs (/api/media/...) and local-disk fallback (/uploads/...).
 * Returns the original URL unchanged for any format it doesn't recognise,
 * so callers can safely pass any image URL without conditional checks.
 *
 * @param {string|null|undefined} url  Full image URL
 * @returns {string|null|undefined}    Thumbnail URL, or the input if unrecognised
 */
export function getThumbUrl(url) {
  if (!url) return url;
  // Insert "thumb-" before the last path segment:
  //   /api/media/1234-abc.webp  →  /api/media/thumb-1234-abc.webp
  //   /uploads/1234-abc.webp    →  /uploads/thumb-1234-abc.webp
  return url.replace(/\/([^/]+)$/, "/thumb-$1");
}
