// Bank of Georgia online payments (https://api.bog.ge/docs/en/payments/introduction).
//
//   getAccessToken  — OAuth 2.0 client-credentials login with the shop's
//                     BOG_CLIENT_ID / BOG_CLIENT_SECRET (Worker secrets).
//   createOrder     — asks the bank for a payment page; returns its order id
//                     and the address to send the member to.
//   getOrder        — the bank's current status of an order (used when a
//                     callback went missing).
//   verifyCallback  — checks the bank's SHA256withRSA signature on a callback
//                     body BEFORE it is parsed, with the bank's public key.
// Card details never reach Cosmeo: members pay on the bank's own page.
const TOKEN_URL = "https://oauth2.bog.ge/auth/realms/bog/protocol/openid-connect/token";
const ORDERS_URL = "https://api.bog.ge/payments/v1/ecommerce/orders";
const RECEIPT_URL = "https://api.bog.ge/payments/v1/receipt/";

// The bank's public key for callback signatures, as published in its docs
// (Callback → Request Header Parameters). BOG_CALLBACK_PUBLIC_KEY overrides
// it (tests, or if the bank ever rotates the key).
export const BOG_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAu4RUyAw3+CdkS3ZNILQh
zHI9Hemo+vKB9U2BSabppkKjzjjkf+0Sm76hSMiu/HFtYhqWOESryoCDJoqffY0Q
1VNt25aTxbj068QNUtnxQ7KQVLA+pG0smf+EBWlS1vBEAFbIas9d8c9b9sSEkTrr
TYQ90WIM8bGB6S/KLVoT1a7SnzabjoLc5Qf/SLDG5fu8dH8zckyeYKdRKSBJKvhx
tcBuHV4f7qsynQT+f2UYbESX/TLHwT5qFWZDHZ0YUOUIvb8n7JujVSGZO9/+ll/g
4ZIWhC1MlJgPObDwRkRd8NFOopgxMcMsDIZIoLbWKhHVq67hdbwpAq9K9WMmEhPn
PwIDAQAB
-----END PUBLIC KEY-----`;

export class BankError extends Error {}

// Payments run only when switched on AND both keys are present.
export function paymentsEnabled(env) {
  return env?.PAYMENTS_ENABLED === "true" && !!env?.BOG_CLIENT_ID && !!env?.BOG_CLIENT_SECRET;
}

// A token is reused for a few minutes within one Worker instance.
let cached = null; // { key, token, until }
export async function getAccessToken(env) {
  const key = env.BOG_CLIENT_ID;
  if (cached && cached.key === key && cached.until > Date.now()) return cached.token;
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(`${env.BOG_CLIENT_ID}:${env.BOG_CLIENT_SECRET}`),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new BankError(`bank login failed (HTTP ${res.status})`);
  cached = { key, token: data.access_token, until: Date.now() + 4 * 60 * 1000 };
  return data.access_token;
}

// amount in lari (e.g. 2). Returns { orderId, redirectUrl }.
export async function createOrder(env, { externalId, productId, description, amount, callbackUrl, successUrl, failUrl, lang = "ka" }) {
  const token = await getAccessToken(env);
  const res = await fetch(ORDERS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "Accept-Language": lang === "en" ? "en" : "ka",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify({
      callback_url: callbackUrl,
      external_order_id: externalId,
      purchase_units: {
        currency: "GEL",
        total_amount: amount,
        basket: [{ product_id: productId, description, quantity: 1, unit_price: amount }],
      },
      redirect_urls: { success: successUrl, fail: failUrl },
      ttl: 30,
    }),
  });
  const data = await res.json().catch(() => ({}));
  const redirectUrl = data?._links?.redirect?.href;
  if (!res.ok || !data.id || !redirectUrl) throw new BankError(`bank order failed (HTTP ${res.status})`);
  return { orderId: String(data.id), redirectUrl };
}

export async function getOrder(env, orderId) {
  const token = await getAccessToken(env);
  const res = await fetch(RECEIPT_URL + encodeURIComponent(orderId), { headers: { Authorization: `Bearer ${token}` } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new BankError(`bank status failed (HTTP ${res.status})`);
  return data;
}

function pemToDer(pem) {
  const b64 = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

export async function verifyCallback(env, rawBody, signatureB64) {
  if (!signatureB64) return false;
  try {
    const key = await crypto.subtle.importKey(
      "spki", pemToDer(env?.BOG_CALLBACK_PUBLIC_KEY || BOG_PUBLIC_KEY),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const sig = Uint8Array.from(atob(String(signatureB64).trim()), (ch) => ch.charCodeAt(0));
    return await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, sig, new TextEncoder().encode(rawBody));
  } catch {
    return false;
  }
}
