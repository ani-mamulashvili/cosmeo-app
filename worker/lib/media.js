// Media (R2) helpers shared by routes.

const MEDIA_PREFIX = "/api/media/";

// "/api/media/<key>" → "<key>"; anything else (e.g. legacy "/uploads/...") → null.
export function mediaKeyFromUrl(url) {
  if (typeof url !== "string" || !url.startsWith(MEDIA_PREFIX)) return null;
  const key = url.slice(MEDIA_PREFIX.length);
  return key || null;
}

export const mediaUrlForKey = (key) => MEDIA_PREFIX + key;

// Deletes an image and its "thumb-<key>" counterpart. Never throws.
export async function deleteMediaUrl(env, url) {
  const key = mediaKeyFromUrl(url);
  if (!key || !env?.MEDIA) return;
  const results = await Promise.allSettled([env.MEDIA.delete(key), env.MEDIA.delete(`thumb-${key}`)]);
  for (const r of results) if (r.status === "rejected") console.error("[media] delete failed:", r.reason?.message || String(r.reason));
}
