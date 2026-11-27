// Item page: the "rate the seller" window shown to a buyer after a deal.

import { Star, X, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/useToast";
import { motion, AnimatePresence } from "framer-motion";
import { useState } from "react";
import { api } from "@/lib/api";
import { useTranslation } from "react-i18next";
import { useEscapeKey } from "@/hooks/useEscapeKey";

// ── Seller Review Modal — buyer rates the seller from a sold listing ──────────
export function SellerReviewModal({ listing, onClose, onSubmitted }) {
  const { t } = useTranslation();
  useEscapeKey(true, onClose);
  const [rating, setRating] = useState(0);
  const [hovered, setHovered] = useState(0);
  const [comment, setComment] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const { toast } = useToast();

  async function submit() {
    if (rating === 0) { toast({ title: t("rv_pick_star"), variant: "destructive" }); return; }
    setLoading(true);
    try {
      await api.reviews.submit({
        listing_id: listing.id,
        seller_id: listing.seller_id,
        rating,
        comment: comment.trim() || null,
        review_type: "seller",
      });
      setDone(true);
      if (onSubmitted) onSubmitted(rating);
    } catch (err) {
      toast({ title: t("rv_submit_failed"), description: err.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }

  const labels = ["", t("review_word_1"), t("review_word_2"), t("review_word_3"), t("review_word_4"), t("review_word_5")];

  return (
    <>
      <motion.div key="sr-bg" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        onClick={onClose} className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50" />
      <motion.div key="sr-sheet"
        initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }}
        transition={{ type: "spring", damping: 30, stiffness: 300 }}
        className="fixed bottom-0 left-0 right-0 max-w-[430px] mx-auto z-50 bg-card rounded-t-[2rem] shadow-2xl"
      >
        <div className="flex justify-center pt-3 pb-1">
          <div className="w-10 h-1.5 rounded-full bg-muted-foreground/20" />
        </div>
        <div className="px-6 pt-2 pb-10">
          <AnimatePresence mode="wait">
            {done ? (
              <motion.div key="sr-done" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
                className="flex flex-col items-center py-8 text-center">
                <div className="h-20 w-20 rounded-full bg-gold-soft flex items-center justify-center mb-4">
                  <Star className="h-10 w-10 text-amber-400 fill-amber-400" />
                </div>
                <h3 className="type-heading text-foreground mb-2">{t("rv_submitted")}</h3>
                <p className="text-muted-foreground font-medium">
                  {t("rv_you_rated")} <span className="text-foreground font-extrabold">@{listing.seller_username}</span> {rating}/5 ★
                </p>
                <Button onClick={onClose}
                  className="mt-8 w-full h-14 rounded-2xl btn-lavender font-bold text-base">
                  {t("rv_done")}
                </Button>
              </motion.div>
            ) : (
              <motion.div key="sr-form" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <div className="flex items-start justify-between mb-5">
                  <div>
                    <h3 className="type-heading text-foreground">{t("rv_rate_seller")}</h3>
                    <p className="text-sm text-muted-foreground font-medium mt-0.5">@{listing.seller_username}</p>
                  </div>
                  <button onClick={onClose} className="h-9 w-9 rounded-full bg-muted flex items-center justify-center shrink-0">
                    <X className="h-4 w-4 text-muted-foreground" />
                  </button>
                </div>
                <div className="flex flex-col items-center mb-6">
                  <div className="flex gap-3 mb-2">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <motion.button key={s} type="button" whileTap={{ scale: 0.85 }}
                        aria-label={t("a11y_rate_stars", { count: s })} aria-pressed={s <= rating}
                        onClick={() => setRating(s)}
                        onMouseEnter={() => setHovered(s)}
                        onMouseLeave={() => setHovered(0)}>
                        <Star className={`h-10 w-10 transition-all ${s <= (hovered || rating) ? "fill-amber-400 text-amber-400 scale-110" : "text-muted-foreground/30"}`} />
                      </motion.button>
                    ))}
                  </div>
                  <AnimatePresence mode="wait">
                    {(hovered || rating) > 0 && (
                      <motion.p key={hovered || rating} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                        className="text-sm font-extrabold text-gold-ink">
                        {labels[hovered || rating]}
                      </motion.p>
                    )}
                  </AnimatePresence>
                </div>
                <div className="mb-6">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-widest mb-2 block">
                    {t("rv_comment_optional")}
                  </label>
                  <textarea
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder={t("rv_placeholder_seller")}
                    rows={3}
                    className="w-full px-4 py-3 rounded-2xl bg-muted text-sm font-medium text-foreground outline-none focus:ring-2 focus:ring-primary/30 transition-shadow placeholder:text-muted-foreground placeholder:font-normal resize-none"
                  />
                </div>
                <Button onClick={submit} disabled={loading || rating === 0}
                  className="w-full h-14 rounded-2xl btn-lavender font-bold text-base disabled:opacity-40">
                  {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <><Star className="h-4 w-4 mr-1.5" />{t("rv_submit")}</>}
                </Button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </>
  );
}
