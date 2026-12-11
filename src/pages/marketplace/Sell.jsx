import { useState, useEffect } from "react";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { useGoBack } from "@/hooks/useGoBack";
import { motion } from "framer-motion";
import { ChevronLeft, Sparkles, MailCheck, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/useToast";
import { useLocation, useParams, useSearch } from "wouter";
import { api } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { useTranslation } from "react-i18next";
import { SellForm } from "./sell/SellForm";

// /sell creates a listing; /sell/:id edits that listing (the owner only).
export default function Sell() {
  const params = useParams();
  const editId = /^\d+$/.test(params?.id || "") ? Number(params.id) : null;
  const { user, setUser, payments } = useAuth();
  // /sell?extra=1: an extra (paid) listing over the free 3, when payments are on.
  const extraOffer = payments?.enabled ? payments.products?.extra_listing : null;
  const search = useSearch();
  const wantsExtra = Boolean(extraOffer) && new URLSearchParams(search).get("extra") === "1";
  // /sell?event=5: "add a listing for this event" from an event page.
  const eventParam = new URLSearchParams(search).get("event");
  const initialEventId = /^\d{1,15}$/.test(eventParam || "") ? Number(eventParam) : null;
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const goBackOrLeave = useGoBack("/home");
  const { t } = useTranslation();

  // ── Active listing count (for 3-listing limit) ────────────────────────────
  const [activeListingCount, setActiveListingCount] = useState(null);

  useEffect(() => {
    if (!user?.email_verified) return;
    api.listings.me()
      // Only free listings count toward the 3 (paid extra listings have paid_until).
      .then(listings => setActiveListingCount(listings.filter(l => l.is_active && !l.paid_until).length))
      .catch(() => setActiveListingCount(0));
  }, [user?.id, user?.email_verified]);

  // ── Email verification gate ───────────────────────────────────────────────
  const [resending, setResending]   = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const handleResend = async () => {
    setResending(true);
    try {
      await api.auth.resendVerification();
      toast({
        title: t("verificationEmailSent"),
        description: t("checkYourInboxLink"),
      });
    } catch (err) {
      toast({ title: t("error"), description: err.message, variant: "destructive" });
    } finally {
      setResending(false);
    }
  };

  const handleRefreshStatus = async () => {
    setRefreshing(true);
    try {
      const me = await api.auth.me();
      setUser(me);
      if (me.email_verified) {
        toast({ title: t("emailVerified"), description: t("youCanNowList") });
      } else {
        toast({ title: t("notYetVerified"), description: t("checkInboxAndRefresh"), variant: "destructive" });
      }
    } catch (err) {
      toast({ title: t("error"), description: err.message, variant: "destructive" });
    } finally {
      setRefreshing(false);
    }
  };

  if (user && !user.email_verified) {
    return (
      <div className="flex flex-col h-full bg-background">
        {/* Header */}
        <div className="page-header" data-page-header>
          <div className="flex items-center gap-3 page-col-narrow">
            <button
              onClick={goBackOrLeave}
              className="h-11 w-11 rounded-full bg-muted flex items-center justify-center shrink-0 hover:bg-muted/70 transition-colors"
              data-testid="button-go-back"
              aria-label={t("goBack")}
            >
              <ChevronLeft className="h-5 w-5 text-foreground" />
            </button>
            <h1 className="type-title text-foreground flex-1 min-w-0">{t("listAnItem")}</h1>
            <span className="md:hidden"><LanguageSwitcher /></span>
          </div>
        </div>

        {/* Gate content */}
        <div className="flex-1 overflow-y-auto flex items-center justify-center p-6">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="w-full max-w-sm flex flex-col items-center text-center gap-5"
          >
            {/* Icon */}
            <div className="w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center">
              <MailCheck className="w-9 h-9 text-primary" />
            </div>

            {/* Copy */}
            <div className="flex flex-col gap-2">
              <h2 className="type-title text-foreground">
                {t("verifyEmailTitle")}
              </h2>
              <p className="text-[14px] text-muted-foreground leading-relaxed">
                {t("verifyEmailBody")}
              </p>
              <p className="text-[12.5px] text-muted-foreground font-medium mt-1">
                {t("verifyEmailSentTo")}{" "}
                <span className="font-bold text-foreground">{user?.email}</span>
              </p>
            </div>

            {/* Actions */}
            <div className="w-full flex flex-col gap-3 mt-1">
              <Button
                onClick={handleResend}
                disabled={resending}
                data-testid="button-resend-verification"
                className="w-full h-12 rounded-2xl btn-lavender font-extrabold text-[14px] hover:opacity-90 transition-opacity disabled:opacity-60"
              >
                {resending ? (
                  <span className="flex items-center gap-2">
                    <span className="h-4 w-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                    {t("sending")}
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    <MailCheck className="h-4 w-4" />
                    {t("resendVerificationEmail")}
                  </span>
                )}
              </Button>

              <Button
                onClick={handleRefreshStatus}
                disabled={refreshing}
                variant="outline"
                data-testid="button-refresh-status"
                className="w-full h-12 rounded-2xl border-border/60 font-bold text-[14px] hover:bg-muted/60 transition-colors disabled:opacity-60"
              >
                {refreshing ? (
                  <span className="flex items-center gap-2">
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    {t("checking")}
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    <RefreshCw className="h-4 w-4" />
                    {t("iveVerifiedMyEmail")}
                  </span>
                )}
              </Button>

              <button
                onClick={goBackOrLeave}
                data-testid="button-go-back-gate"
                className="text-[13.5px] text-muted-foreground font-semibold py-2 hover:text-foreground transition-colors"
              >
                {t("goBack")}
              </button>
            </div>

            {/* Spam note */}
            <p className="text-[12px] text-muted-foreground text-center leading-relaxed px-2">
              {t("verifyEmailSpamNote")}
            </p>
          </motion.div>
        </div>
      </div>
    );
  }
  // ── Listing limit gate ────────────────────────────────────────────────────
  // ADMIN is exempt — the cap bounds beta testers (VIP), not the site's
  // own operator/owner account. Mirrors the same exemption enforced
  // server-side in POST /api/listings.
  // Editing doesn't add a listing, so the 3-listing limit doesn't apply to it.
  if (!editId && !wantsExtra && user && user.email_verified && user.access_status !== "ADMIN" && activeListingCount >= 3) {
    return (
      <div className="flex flex-col h-full bg-background">
        {/* Header */}
        <div className="page-header" data-page-header>
          <div className="flex items-center gap-3 page-col-narrow">
            <button
              onClick={goBackOrLeave}
              className="h-11 w-11 rounded-full bg-muted flex items-center justify-center shrink-0 hover:bg-muted/70 transition-colors"
              data-testid="button-go-back-limit"
              aria-label={t("goBack")}
            >
              <ChevronLeft className="h-5 w-5 text-foreground" />
            </button>
            <h1 className="type-title text-foreground flex-1 min-w-0">{t("listAnItem")}</h1>
            <span className="md:hidden"><LanguageSwitcher /></span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto flex items-center justify-center p-6">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="w-full max-w-sm flex flex-col items-center text-center gap-5"
          >
            <div className="w-20 h-20 rounded-full bg-gold-soft flex items-center justify-center">
              <Sparkles className="w-9 h-9 text-gold-ink" />
            </div>

            <div className="flex flex-col gap-2">
              <h2 className="type-title text-foreground">
                {t("listingLimitTitle")}
              </h2>
              <p className="text-[14px] text-muted-foreground leading-relaxed">
                {t("listingLimitBody")}
              </p>
            </div>

            <div className="w-full flex flex-col gap-3 mt-1">
              {extraOffer && (
                <Button
                  onClick={() => setLocation("/sell?extra=1")}
                  data-testid="button-extra-listing"
                  className="w-full h-12 rounded-2xl bg-gold hover:brightness-95 text-on-pastel font-extrabold text-[14px]"
                >
                  {t("extra_listing_btn", { price: extraOffer.amount, days: extraOffer.days })}
                </Button>
              )}
              <Button
                onClick={() => setLocation("/profile")}
                data-testid="button-go-to-listings"
                className="w-full h-12 rounded-2xl btn-lavender font-extrabold text-[14px] hover:opacity-90 transition-opacity"
              >
                {t("goToMyListings")}
              </Button>
              <button
                onClick={goBackOrLeave}
                data-testid="button-go-back-limit-link"
                className="text-[13.5px] text-muted-foreground font-semibold py-2 hover:text-foreground transition-colors"
              >
                {t("goBack")}
              </button>
            </div>
          </motion.div>
        </div>
      </div>
    );
  }
  // ── End gate ──────────────────────────────────────────────────────────────

  // Verified non-admin sellers: wait for the active-listing count before
  // showing the form, so it can't flash and then swap to the limit gate.
  if (!editId && user && user.email_verified && user.access_status !== "ADMIN" && activeListingCount === null) {
    return null;
  }

  return <SellForm editId={editId} extra={wantsExtra} initialEventId={editId ? null : initialEventId} />;
}

// The listing form lives in its own component so that every hook it uses is
// always called. Previously these hooks sat *below* the early returns above,
// so whenever a gate condition changed between renders (count loaded, email
// verified, tab refocus refreshed /me) React saw a different number of hooks
// and the whole app crashed with a blank screen.
