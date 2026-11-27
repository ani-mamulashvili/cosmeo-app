// Sell form: the frame around the three steps (header, step switching, the
// Next button and the success screen). Data and logic live in useSellForm.js.
import { useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { CheckCircle2, ChevronLeft, ArrowRight, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { slide } from "./sellOptions";
import { useSellForm } from "./useSellForm";
import { PhotoStep } from "./PhotoStep";
import { DetailsStep } from "./DetailsStep";
import { PriceStep } from "./PriceStep";

// editId: edit that listing instead of creating a new one.
export function SellForm({ editId = null, extra = false, initialEventId = null }) {
  const form = useSellForm({ editId, extra, initialEventId });
  const {
    setLocation, t, step, direction, success, isUploading, STEP_LABELS, goNext, goBack, loadingEdit,
  } = form;

  // Each step starts at the top (the next step's heading was hidden under the
  // header when the previous step had been scrolled down). Phones scroll the
  // step area or the app frame; computers scroll the page itself.
  const stepAreaRef = useRef(null);
  useEffect(() => {
    if (stepAreaRef.current) stepAreaRef.current.scrollTop = 0;
    document.querySelectorAll("[data-scroll-container]").forEach((el) => { el.scrollTop = 0; });
    window.scrollTo({ top: 0 });
  }, [step]);

  if (loadingEdit) {
    return (
      <div className="flex h-full items-center justify-center bg-background" data-testid="edit-loading">
        <span className="h-6 w-6 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
      </div>
    );
  }

  if (success) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center bg-background">
        <motion.div
          initial={{ scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 200, damping: 18 }}
          className="flex flex-col items-center bg-card p-10 rounded-[3rem] card-shadow w-full max-w-[340px]"
        >
          <div className="relative">
            <div className="rounded-full bg-green-100 p-6 mb-5">
              <CheckCircle2 className="h-16 w-16 text-green-500" />
            </div>
            <motion.div
              initial={{ scale: 0 }}
              animate={{ scale: [0, 1.4, 1] }}
              transition={{ delay: 0.3, duration: 0.5 }}
              className="absolute -top-1 -right-1 h-8 w-8 rounded-full bg-blush-soft flex items-center justify-center shadow-sm"
            >
              <Sparkles className="h-4 w-4 text-blush-ink" />
            </motion.div>
          </div>
          <h1 className="type-title text-foreground mb-2">{t("listed")}</h1>
          <p className="text-muted-foreground font-medium">{t("itemIsLive")}</p>
          <p className="text-xs text-muted-foreground mt-3">{t("takingToFeed")}</p>
        </motion.div>
      </div>
    );
  }


  return (
    <div className="flex flex-col h-full bg-background">

      {/* ── Sticky header ──────────────────────────────────────────────── */}
      <div className="sticky top-0 z-30 bg-card/95 backdrop-blur-xl pt-11 pb-4 px-5 border-b border-border/20">
        <div className="md:max-w-2xl md:mx-auto">
        <div className="flex items-center gap-3 mb-4">
          <button
            onClick={step > 0 ? goBack : () => { window.history.length > 1 ? window.history.back() : setLocation("/"); }}
            aria-label={t("goBack")}
            className="h-11 w-11 rounded-full bg-muted flex items-center justify-center shrink-0 hover:bg-muted/70 transition-colors"
          >
            <ChevronLeft className="h-5 w-5 text-foreground" />
          </button>
          <div className="flex-1">
            <h1 className="type-title text-foreground">{editId ? t("sl_edit_title") : t("listAnItem")}</h1>
            <p className="text-xs text-muted-foreground font-medium">
              {t("stepLabel")} {step + 1} {t("ofLabel")} {STEP_LABELS.length} · {STEP_LABELS[step]}
            </p>
          </div>
          {/* Hidden on desktop — DesktopNav handles lang switching there */}
          <span className="md:hidden ml-1"><LanguageSwitcher /></span>
        </div>
        <div className="flex gap-1.5">
          {STEP_LABELS.map((_, i) => (
            <div key={i} className={`h-1.5 flex-1 rounded-full transition-all duration-300 ${i <= step ? "bg-primary" : "bg-muted"}`} />
          ))}
        </div>
        </div>
      </div>

      {/* ── Animated step content ──────────────────────────────────────── */}
      <div ref={stepAreaRef} className="flex-1 overflow-y-auto no-scrollbar">
        <AnimatePresence mode="wait" custom={direction}>
          <motion.div
            key={step}
            custom={direction}
            variants={slide}
            initial="enter"
            animate="center"
            exit="exit"
            className="p-5 pb-36 flex flex-col gap-5 md:max-w-2xl md:mx-auto md:w-full"
          >

            {/* ══ STEP 0: Category + Photos ══════════════════════════════ */}
            {step === 0 && <PhotoStep form={form} />}

            {/* ══ STEP 1: Details ════════════════════════════════════════ */}
            {step === 1 && <DetailsStep form={form} />}

            {/* ══ STEP 2: Pricing ════════════════════════════════════════ */}
            {step === 2 && <PriceStep form={form} />}

          </motion.div>
        </AnimatePresence>
      </div>

      {/* ── Sticky bottom Next button (steps 0 & 1) ──────────────────── */}
      {step < 2 && (
        <div className="sticky bottom-0 left-0 right-0 z-30 p-5 bg-gradient-to-t from-background via-background/95 to-transparent pt-10">
          <motion.div whileTap={{ scale: 0.97 }}>
            <Button
              type="button"
              onClick={goNext}
              // Disabled at the button level (not just inside goNext) so a
              // real click while images are uploading never even fires the
              // handler — the browser's native `disabled` attribute blocks
              // it outright, independent of the navigatingRef guard.
              disabled={step === 0 && isUploading}
              className="w-full h-14 rounded-2xl btn-lavender font-extrabold text-base hover:opacity-90 transition-opacity flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {step === 0 && isUploading ? (
                <>
                  <span className="h-5 w-5 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                  {t("sl_uploading_photos")}
                </>
              ) : (
                <>
                  {step === 1 ? t("nextSetPrice") : t("nextDetails")}
                  <ArrowRight className="h-5 w-5" />
                </>
              )}
            </Button>
          </motion.div>
        </div>
      )}
    </div>
  );
}
