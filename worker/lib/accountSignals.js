// Sign-up protection without phone checks (free):
//   - canonicalEmail: one inbox = one account (Gmail dots, "+anything"),
//   - account signals: a scrambled code of the browser ("device") and of the
//     internet connection ("network") an account used, so the admin sees
//     "maybe the same person as @x" (accounts are flagged, never blocked),
//   - Cloudflare Turnstile ("I'm human" check) on sign-up, when configured.
// The database side is migrations/0005_signup_protection.sql.
import { getJwtSecret } from "./tokens.js";
import { clientIp } from "./rateLimit.js";

export const SIGNAL_RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

// Same rule as the SQL in migration 0005 (tests check they agree).
export function canonicalEmail(email) {
  const e = String(email || "").trim().toLowerCase();
  const at = e.indexOf("@");
  if (at === -1) return e;
  let local = e.slice(0, at);
  const domain = e.slice(at + 1);
  const plus = local.indexOf("+");
  if (plus !== -1) local = local.slice(0, plus);
  if (domain === "gmail.com" || domain === "googlemail.com") return `${local.replaceAll(".", "")}@gmail.com`;
  return `${local}@${domain}`;
}

// The browser's random device code (src/lib/device.js): a UUID.
const DEVICE_ID = /^[A-Za-z0-9-]{16,64}$/;
export const validDeviceId = (v) => typeof v === "string" && DEVICE_ID.test(v);

// IPv6 home connections get a whole /64 block and change the last part often,
// so only the first half identifies the connection.
export function networkOf(ip) {
  if (!ip || !ip.includes(":")) return ip || "";
  const mapped = ip.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i); // IPv4 written as IPv6
  if (mapped) return mapped[1];
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

async function scramble(env, kind, value) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(`account-signals:${getJwtSecret(env)}`),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${kind}:${value}`));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Remembers the device and network this account used (sign-up and login).
// Never throws: a failure here must not stop anyone from signing in.
export async function recordSignals(c, userId, deviceId) {
  try {
    const now = new Date().toISOString();
    const values = [["network", networkOf(clientIp(c))]];
    if (validDeviceId(deviceId)) values.push(["device", deviceId]);
    const db = c.env.DB;
    await db.batch(await Promise.all(values.map(async ([kind, value]) =>
      db.prepare(
        `INSERT INTO account_signals (user_id, kind, value_hash, first_seen, last_seen) VALUES (?1, ?2, ?3, ?4, ?4)
         ON CONFLICT (user_id, kind, value_hash) DO UPDATE SET last_seen = excluded.last_seen`
      ).bind(userId, kind, await scramble(c.env, kind, value), now))));
  } catch (err) {
    console.error("[account-signals] record failed:", err?.message || String(err));
  }
}

// For the admin user list: { userId: [{ id, username, kind }] } — other live
// accounts that used the same device (any time in the last 90 days) or the
// same network within a day of each other (weaker: shared Wi-Fi or mobile
// data can be a coincidence).
export async function linkedAccounts(db, userIds) {
  const ids = [...new Set(userIds)].filter(Number.isInteger).slice(0, 100);
  if (!ids.length) return {};
  const marks = ids.map((_, i) => `?${i + 1}`).join(",");
  const { results } = await db.prepare(
    `SELECT DISTINCT a.user_id AS user_id, a.kind AS kind, u.id AS id, u.username AS username
     FROM account_signals a
     JOIN account_signals b ON b.kind = a.kind AND b.value_hash = a.value_hash AND b.user_id <> a.user_id
     JOIN users u ON u.id = b.user_id AND u.deleted_at IS NULL
     WHERE a.user_id IN (${marks})
       AND (a.kind = 'device' OR abs(julianday(a.last_seen) - julianday(b.last_seen)) <= 1)
     ORDER BY a.user_id, a.kind, u.username`
  ).bind(...ids).all();
  const out = {};
  for (const r of results) {
    const list = (out[r.user_id] ||= []);
    // A device link already says it all; skip the weaker network link to the same account.
    if (r.kind === "network" && list.some((l) => l.id === r.id && l.kind === "device")) continue;
    list.push({ id: r.id, username: r.username, kind: r.kind });
  }
  return out;
}

// Daily job: forget signals not seen for SIGNAL_RETENTION_DAYS.
export async function pruneSignals(env) {
  const cutoff = new Date(Date.now() - SIGNAL_RETENTION_DAYS * DAY_MS).toISOString();
  const r = await env.DB.prepare("DELETE FROM account_signals WHERE last_seen < ?1").bind(cutoff).run();
  console.log(`[account-signals] pruned=${r.meta?.changes ?? 0} older_than=${cutoff}`);
}

// ── Cloudflare Turnstile ("I'm human" check) ─────────────────────────────────
// On only when BOTH the public site key (wrangler.jsonc var TURNSTILE_SITE_KEY)
// and the secret (Worker secret TURNSTILE_SECRET_KEY) are set, so a half-done
// setup can never block every sign-up.
export const turnstileEnabled = (env) => Boolean(env?.TURNSTILE_SITE_KEY && env?.TURNSTILE_SECRET_KEY);
export const HUMAN_CHECK_FAILED = "Please confirm you're not a robot and try again.";
export const HUMAN_CHECK_UNAVAILABLE = "The security check is temporarily unavailable. Please try again in a minute.";

// Returns null when the visitor passed, otherwise { status, error }.
export async function checkHuman(c, token) {
  if (!turnstileEnabled(c.env)) return null;
  if (typeof token !== "string" || !token || token.length > 2048) return { status: 400, error: HUMAN_CHECK_FAILED };
  const form = new FormData();
  form.append("secret", c.env.TURNSTILE_SECRET_KEY);
  form.append("response", token);
  const ip = clientIp(c);
  if (ip && ip !== "local") form.append("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
    const data = await res.json();
    if (data?.success === true) return null;
    console.log(`[turnstile] refused: ${(data?.["error-codes"] || []).join(",") || "unknown"}`);
    return { status: 400, error: HUMAN_CHECK_FAILED };
  } catch (err) {
    console.error("[turnstile] check unavailable:", err?.message || String(err));
    return { status: 503, error: HUMAN_CHECK_UNAVAILABLE };
  }
}
