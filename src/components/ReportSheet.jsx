// Report a member (and optionally the listing / chat) to the moderators.
// Used in the chat and on the public seller page.
import { motion, AnimatePresence } from "framer-motion";
import { useState, useEffect } from "react";
import {
  ChevronLeft, Loader2, X, CheckCircle2,
} from "lucide-react";
import { api } from "@/lib/api";
import { useToast } from "@/hooks/useToast";
import { useTranslation } from "react-i18next";
import { useEscapeKey } from "@/hooks/useEscapeKey";

const REPORT_REASONS = [
  "report_reason_scam",
  "report_reason_fake_listing",
  "report_reason_offplatform",
  "report_reason_harassment",
  "report_reason_counterfeit",
  "report_reason_other",
];

export default function ReportSheet({ open, onClose, conversationId, reportedUserId, listingId }) {
  const { t } = useTranslation();
  useEscapeKey(open, onClose);
  const { toast } = useToast();
  const [step, setStep] = useState("pick");
  const [reason, setReason] = useState(null);
  const [detail, setDetail] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Reset state when opening
  useEffect(() => {
    if (open) { setStep("pick"); setReason(null); setDetail(""); }
  }, [open]);

  // Prevent the page behind from scrolling while the dialog is open
  useEffect(() => {
    if (open) {
      const prev = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => { document.body.style.overflow = prev; };
    }
  }, [open]);

  // Escape closes the dialog (keyboard users), like every other dialog.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === "Escape" && !submitting) onClose?.(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, submitting, onClose]);

  async function submit() {
    setSubmitting(true);
    try {
      await api.reports.create({
        reported_user_id: reportedUserId,
        listing_id: listingId,
        conversation_id: conversationId,
        reason,
        detail: detail.trim(),
      });
      setStep("done");
    } catch (err) {
      toast({ title: t("report_error"), description: err.message, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        /*
         * Full-viewport overlay — this is the flex container that does the
         * centering.  z-[200] ensures it sits above the app shell's stacking
         * context (which uses z-[80] for the desktop nav and z-30 for chat
         * header).  Padding respects iPhone safe-area insets on all four sides
         * so the modal card is never hidden behind the notch or home indicator.
         */
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50"
          style={{
            paddingTop:    "env(safe-area-inset-top,    16px)",
            paddingBottom: "env(safe-area-inset-bottom, 16px)",
            paddingLeft:   "env(safe-area-inset-left,   16px)",
            paddingRight:  "env(safe-area-inset-right,  16px)",
          }}
          onClick={onClose}
        >
          {/*
           * Modal card — stopPropagation keeps clicks inside from closing the
           * dialog.  max-h + overflow-y-auto makes long content scroll rather
           * than overflow off-screen.  16px horizontal margin keeps it away
           * from the screen edges on narrow phones.
           */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 16 }}
            animate={{ opacity: 1, scale: 1,    y: 0  }}
            exit={{   opacity: 0, scale: 0.95, y: 16  }}
            transition={{ type: "spring", damping: 28, stiffness: 300 }}
            className="w-full max-w-sm bg-background rounded-3xl shadow-2xl flex flex-col mx-4"
            style={{ maxHeight: "90dvh" }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={t("report_sheet_title")}
          >
            {/* Scrollable body */}
            <div className="overflow-y-auto overscroll-contain flex-1">

              {step === "pick" && (
                <div className="px-5 pt-5 pb-6">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="type-heading">{t("report_sheet_title")}</h2>
                    <button type="button" onClick={onClose} aria-label={t("dismiss")} className="p-1.5 rounded-xl hover:bg-muted">
                      <X size={18} className="text-muted-foreground" />
                    </button>
                  </div>
                  <p className="text-[13px] text-muted-foreground mb-4">{t("report_sheet_subtitle")}</p>
                  <div className="space-y-2">
                    {REPORT_REASONS.map((rk) => (
                      <button
                        key={rk}
                        onClick={() => { setReason(rk); setStep("detail"); }}
                        className="w-full text-left px-4 py-3 rounded-2xl border border-border/60 bg-muted/40 hover:border-primary/40 hover:bg-primary/5 transition-all text-[13.5px] font-semibold"
                      >
                        {t(rk)}
                      </button>
                    ))}
                  </div>
                  {/* Cancel button always visible at the bottom */}
                  <button
                    onClick={onClose}
                    className="mt-4 w-full py-3 rounded-2xl bg-muted text-muted-foreground font-bold text-[13.5px] hover:bg-muted/80 transition-colors"
                  >
                    {t("cancel") || "Cancel"}
                  </button>
                </div>
              )}

              {step === "detail" && (
                <div className="px-5 pt-5 pb-6">
                  <div className="flex items-center gap-2 mb-4">
                    <button onClick={() => setStep("pick")} className="p-1.5 rounded-xl hover:bg-muted">
                      <ChevronLeft size={18} className="text-muted-foreground" />
                    </button>
                    <h2 className="type-heading">{t("report_detail_title")}</h2>
                  </div>
                  <div className="rounded-2xl bg-primary/8 border border-primary/20 px-3 py-2 mb-4 text-[12.5px] text-primary font-semibold">
                    {t(reason)}
                  </div>
                  <textarea
                    value={detail}
                    onChange={(e) => setDetail(e.target.value)}
                    placeholder={t("report_detail_placeholder")}
                    rows={4}
                    maxLength={500}
                    className="w-full rounded-2xl border border-border/60 bg-muted/50 px-4 py-3 text-[13.5px] resize-none outline-none focus:border-primary/50 transition-colors"
                  />
                  <p className="text-right text-[11px] text-muted-foreground mt-1">{detail.length}/500</p>
                  <button
                    onClick={submit}
                    disabled={submitting}
                    className="mt-3 w-full py-3.5 rounded-2xl btn-lavender font-extrabold text-[14px] disabled:opacity-50 transition-opacity"
                  >
                    {submitting ? (
                      <span className="flex items-center justify-center gap-2">
                        <Loader2 size={14} className="animate-spin" />
                        {t("report_submitting")}
                      </span>
                    ) : t("report_submit_btn")}
                  </button>
                  <p className="text-center text-[11.5px] text-muted-foreground mt-3">
                    {t("report_privacy_note")}
                  </p>
                </div>
              )}

              {step === "done" && (
                <div className="px-5 pt-8 pb-8 flex flex-col items-center text-center">
                  <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-4">
                    <CheckCircle2 size={32} className="text-primary" />
                  </div>
                  <h2 className="type-heading mb-2">{t("report_done_title")}</h2>
                  <p className="text-[13.5px] text-muted-foreground max-w-[280px] leading-relaxed">
                    {t("report_done_desc")}
                  </p>
                  <button
                    onClick={onClose}
                    className="mt-6 px-8 py-3 rounded-2xl bg-muted font-bold text-[14px]"
                  >
                    {t("report_done_close")}
                  </button>
                </div>
              )}

            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
