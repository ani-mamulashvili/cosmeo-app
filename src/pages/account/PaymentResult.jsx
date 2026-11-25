// /payment/:id — where the bank sends the member back after paying.
// The page only shows what the server knows; the server learns it from the
// bank itself (signed message, or by asking the bank), never from this page.
import { useEffect, useState } from "react";
import { useParams, Link } from "wouter";
import { useTranslation } from "react-i18next";
import { CheckCircle2, XCircle, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { usePageTitle } from "@/hooks/usePageTitle";

const POLL_MS = 2500;
const GIVE_UP_MS = 90_000;

export default function PaymentResult() {
  const { id } = useParams();
  const { t } = useTranslation();
  const [payment, setPayment] = useState(null);
  const [gaveUp, setGaveUp] = useState(false);
  usePageTitle(t("pay_title"));

  useEffect(() => {
    let alive = true;
    const started = Date.now();
    let timer;
    const check = async () => {
      try {
        const p = await api.payments.get(id);
        if (!alive) return;
        setPayment(p);
        if (p.status !== "pending" && p.status !== "created") return;
      } catch { /* try again */ }
      if (Date.now() - started > GIVE_UP_MS) { setGaveUp(true); return; }
      timer = setTimeout(check, POLL_MS);
    };
    check();
    return () => { alive = false; clearTimeout(timer); };
  }, [id]);

  const status = payment?.status;
  const itemLink = payment?.listing_id ? `/item/${payment.listing_id}` : "/profile";
  const done = status === "paid";
  const failed = status === "failed" || status === "refunded";

  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center bg-background" data-testid="payment-result">
      {done ? <CheckCircle2 className="h-16 w-16 text-green-500" />
        : failed ? <XCircle className="h-16 w-16 text-red-500" />
        : <Loader2 className="h-12 w-12 text-primary animate-spin" />}
      <h1 className="text-xl font-black text-foreground">
        {done ? t("pay_done") : failed ? t("pay_failed") : gaveUp ? t("pay_still_checking") : t("pay_checking")}
      </h1>
      {done && (
        <p className="text-sm font-medium text-muted-foreground max-w-[280px]">
          {payment.product === "boost" ? t("pay_done_boost") : t("pay_done_extra")}
        </p>
      )}
      {failed && <p className="text-sm font-medium text-muted-foreground max-w-[280px]">{t("pay_failed_hint")}</p>}
      {(done || failed || gaveUp) && (
        <Link href={itemLink} className="mt-2 rounded-2xl bg-primary/10 px-5 py-2.5 text-sm font-bold text-primary">
          {payment?.listing_id ? t("pay_to_listing") : t("goToMyListings")}
        </Link>
      )}
    </div>
  );
}
