// GET /api/media/<key> — serves an uploaded image from the private R2 bucket.
import { Hono } from "hono";

const media = new Hono();

media.get("/*", async (c) => {
  const key = c.req.path.replace(/^\/api\/media\//, "");
  if (!key || key.includes("..")) return c.json({ error: "Invalid path" }, 400);
  const obj = await c.env.MEDIA.get(key);
  if (!obj) return c.json({ error: "Image not found" }, 404);
  const headers = new Headers();
  headers.set("Content-Type", obj.httpMetadata?.contentType || "application/octet-stream");
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  // Never let a browser reinterpret an uploaded file as something else (e.g. HTML).
  headers.set("X-Content-Type-Options", "nosniff");
  // Opened directly as a page, an upload can never run scripts or load anything.
  headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
  if (obj.httpEtag) headers.set("ETag", obj.httpEtag);
  if (obj.size !== undefined) headers.set("Content-Length", String(obj.size));
  return new Response(obj.body, { headers });
});

export default media;
