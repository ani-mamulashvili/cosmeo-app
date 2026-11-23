// Password hashing with the platform's built-in Web Crypto (PBKDF2-SHA-256).
//
// Replaces bcryptjs, which is too CPU-heavy for Workers. Stored format:
//   pbkdf2_sha256$<iterations>$<salt, base64>$<hash, base64>
// 100,000 iterations is the maximum Cloudflare Workers' Web Crypto allows for
// PBKDF2. Each password gets its own random 16-byte salt.

export const PBKDF2_ITERATIONS = 100_000;
export const MAX_PASSWORD_LENGTH = 1024; // bounds hashing work per request

const encoder = new TextEncoder();
const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (s) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

// Constant-time comparison of two byte arrays.
function equalBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${toBase64(salt)}$${toBase64(hash)}`;
}

// Returns false (never throws) for a wrong password or a malformed stored hash.
export async function verifyPassword(password, stored) {
  if (typeof password !== "string" || typeof stored !== "string") return false;
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2_sha256") return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > PBKDF2_ITERATIONS) return false;
  let salt, expected;
  try {
    salt = fromBase64(parts[2]);
    expected = fromBase64(parts[3]);
  } catch {
    return false;
  }
  const actual = await derive(password, salt, iterations);
  return equalBytes(actual, expected);
}

// Spends the same work as a real check, so "no such account" and "wrong
// password" take similar time (no account enumeration by timing).
const DUMMY_SALT = new Uint8Array(16);
export async function burnPasswordCheck(password) {
  await derive(typeof password === "string" ? password : "", DUMMY_SALT, PBKDF2_ITERATIONS);
}
