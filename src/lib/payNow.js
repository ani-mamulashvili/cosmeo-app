// Send the member to the bank's payment page for a paid extra.
// product: "boost" | "extra_listing". Throws with the server's message on failure.
import { api } from "@/lib/api";
import i18n from "@/i18n";

export async function payNow(product, listingId) {
  const { redirect_url: url } = await api.payments.start(product, listingId, i18n.language === "en" ? "en" : "ka");
  if (!/^https:\/\/[a-z0-9.-]*bog\.ge\//i.test(url || "")) throw new Error("Unexpected payment address");
  window.location.assign(url);
}
