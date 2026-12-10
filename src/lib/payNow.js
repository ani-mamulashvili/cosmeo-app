// Send the member to the bank's payment page for a paid extra.
// product: "boost" | "extra_listing". Throws with the server's message on failure.
import { api } from "@/lib/api";
import i18n from "@/i18n";

// Only the bank's own https pages: bog.ge or one of its sub-domains (e.g.
// payment.bog.ge). The address is parsed, not pattern-matched: the old check
// also let look-alike domains such as "evilbog.ge" through (fixed 2026-12-09,
// tests/worker/frontend-app.test.mjs V4).
export function isBankPaymentUrl(url) {
  let u;
  try { u = new URL(String(url || "")); } catch { return false; }
  const host = u.hostname.toLowerCase();
  return u.protocol === "https:" && !u.username && !u.password && (host === "bog.ge" || host.endsWith(".bog.ge"));
}

export async function payNow(product, listingId) {
  const { redirect_url: url } = await api.payments.start(product, listingId, i18n.language === "en" ? "en" : "ka");
  if (!isBankPaymentUrl(url)) throw new Error("Unexpected payment address");
  window.location.assign(url);
}
