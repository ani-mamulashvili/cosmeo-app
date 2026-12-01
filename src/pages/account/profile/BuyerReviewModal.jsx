// Profile: the "rate the buyer" window a seller sees after marking an item sold.

import { Star, CheckCircle2, X, Loader2, Search } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { api } from "@/lib/api";
import { useToast } from "@/hooks/useToast";
import { useTranslation } from "react-i18next";
import { useEscapeKey } from "@/hooks/useEscapeKey";

// ── Buyer Review Modal — seller rates the buyer after a sale ──────────────────
export function BuyerReviewModal({ listing, onClose, onSubmitted }) {
  const { t } = useTranslation();
  useEscapeKey(true, onClose);
  const [buyers, setBuyers] = useState([]);
  const [loadingBuyers, setLoadingBuyers] = useState(true);
  const [selectedBuyer, setSelectedBuyer] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [rating, setRating] = useState(0);
  const [hovered, setHovered] = useState(0);
  const [comment, setComment] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    api.listings.buyers(listing.id)
      .then(data => {
        const list = data || [];
        setBuyers(list);
        if (list.length === 1) setSelectedBuyer(list[0]);
      })
      .catch(() => {})
      .finally(() => setLoadingBuyers(false));
  }, [listing.id]);

  useEffect(() => {
    if (!searchQuery || searchQuery.length < 2) { setSearchResults([]); return; }
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const results = await api.users.search(searchQuery);
        setSearchResults(results || []);
      } catch { setSearchResults([]); }
      finally { setSearching(false); }
    }, 350);
    return () => clearTimeout(t);
  }, [searchQuery]);

  async function submit() {
    if (!selectedBuyer) { toast({ title: t("pr_select_buyer"), variant: "destructive" }); return; }
    if (rating === 0) { toast({ title: t("rv_pick_star"), variant: "destructive" }); return; }
    setLoading(true);
    try {
      await api.reviews.submit({
        listing_id: listing.id,
        buyer_id: selectedBuyer.id,
        rating,
        comment: comment.trim() || null,
        review_type: "buyer",
      });
      setDone(true);
      onSubmitted(rating);
    } catch (err) {
      toast({ title: t("rv_submit_failed"), description: err.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }

  const labels = ["", t("review_word_1"), t("review_word_2"), t("review_word_3"), t("review_word_4"), t("review_word_5")];

  return (
    <>
      <motion.div key="rv-bg" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        onClick={onClose} className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50" />
      <motion.div key="rv-sheet"
        initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }}
        transition={{ type: "spring", damping: 30, stiffness: 300 }}
        className="fixed bottom-0 left-0 right-0 max-w-[430px] mx-auto z-50 bg-card rounded-t-[2rem] shadow-2xl max-h-[90vh] overflow-y-auto"
      >
        <div className="flex justify-center pt-3 pb-1 sticky top-0 bg-card z-10">
          <div className="w-10 h-1.5 rounded-full bg-muted-foreground/20" />
        </div>
        <div className="px-6 pt-2 pb-10">
          <AnimatePresence mode="wait">
            {done ? (
              <motion.div key="rv-done" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
                className="flex flex-col items-center py-8 text-center">
                <div className="h-20 w-20 rounded-full bg-gold-soft flex items-center justify-center mb-4">
                  <Star className="h-10 w-10 text-amber-400 fill-amber-400" />
                </div>
                <h3 className="type-heading text-foreground mb-2">{t("pr_review_saved")}</h3>
                <p className="text-muted-foreground font-medium">
                  {t("rv_you_rated")} <span className="text-foreground font-extrabold">@{selectedBuyer?.username}</span> {t("pr_as_buyer")}
                </p>
                <Button onClick={onClose}
                  className="mt-8 w-full h-14 rounded-2xl btn-lavender font-bold text-base">
                  {t("rv_done")}
                </Button>
              </motion.div>
            ) : (
              <motion.div key="rv-form" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <div className="flex items-start justify-between mb-5">
                  <div>
                    <h3 className="type-heading text-foreground">{t("pr_rate_buyer")}</h3>
                    <p className="text-sm text-muted-foreground font-medium mt-0.5 line-clamp-1">{listing.title}</p>
                  </div>
                  <button onClick={onClose} className="h-9 w-9 rounded-full bg-muted flex items-center justify-center shrink-0">
                    <X className="h-4 w-4 text-muted-foreground" />
                  </button>
                </div>

                {/* Buyer selection */}
                <div className="mb-5">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-widest mb-2 block">
                    {t("pr_who_bought")}
                  </label>

                  {loadingBuyers ? (
                    <div className="h-14 bg-muted rounded-2xl animate-pulse" />
                  ) : buyers.length > 0 ? (
                    <div className="flex flex-col gap-2">
                      {buyers.map(b => (
                        <button key={b.id} onClick={() => setSelectedBuyer(b)}
                          className={`flex items-center gap-3 px-4 py-3 rounded-2xl border-2 transition-all ${
                            selectedBuyer?.id === b.id
                              ? "border-primary bg-primary/5"
                              : "border-border hover:border-primary/40"
                          }`}>
                          <Avatar className="h-9 w-9">
                            <AvatarImage src={b.avatar_url} />
                            <AvatarFallback className="bg-primary/10 text-primary font-black text-sm">
                              {b.username.slice(0, 2).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <span className="font-extrabold text-foreground">@{b.username}</span>
                          {selectedBuyer?.id === b.id && (
                            <CheckCircle2 className="h-4 w-4 text-primary ml-auto" />
                          )}
                        </button>
                      ))}
                      <p className="text-xs text-muted-foreground font-medium text-center mt-1">
                        {t("pr_or_search")}
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground font-medium mb-2">
                      {t("pr_no_chat_buyers")}
                    </p>
                  )}

                  {/* Username search */}
                  <div className="relative mt-2">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t("pr_search_username")}
                      className="w-full pl-9 pr-4 h-12 rounded-2xl bg-muted text-sm font-medium text-foreground outline-none focus:ring-2 focus:ring-primary/30 transition-shadow"
                    />
                    {searching && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-primary" />}
                  </div>
                  {searchResults.length > 0 && (
                    <div className="mt-2 flex flex-col gap-1">
                      {searchResults.map(u => (
                        <button key={u.id} onClick={() => { setSelectedBuyer(u); setSearchQuery(""); setSearchResults([]); }}
                          className="flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-muted transition-colors text-left">
                          <Avatar className="h-7 w-7">
                            <AvatarImage src={u.avatar_url} />
                            <AvatarFallback className="bg-primary/10 text-primary font-black text-xs">
                              {u.username.slice(0, 2).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <span className="font-bold text-sm text-foreground">@{u.username}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {selectedBuyer && buyers.every(b => b.id !== selectedBuyer.id) && (
                    <div className="mt-2 flex items-center gap-3 px-4 py-3 rounded-2xl border-2 border-primary bg-primary/5">
                      <Avatar className="h-9 w-9">
                        <AvatarImage src={selectedBuyer.avatar_url} />
                        <AvatarFallback className="bg-primary/10 text-primary font-black text-sm">
                          {selectedBuyer.username.slice(0, 2).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <span className="font-extrabold text-foreground">@{selectedBuyer.username}</span>
                      <CheckCircle2 className="h-4 w-4 text-primary ml-auto" />
                    </div>
                  )}
                </div>

                {/* Stars */}
                <div className="flex flex-col items-center mb-5">
                  <div className="flex gap-3 mb-2">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <motion.button key={s} type="button" whileTap={{ scale: 0.94 }}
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

                {/* Comment */}
                <div className="mb-5">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-widest mb-2 block">
                    {t("rv_comment_optional")}
                  </label>
                  <textarea
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder={t("pr_placeholder_buyer")}
                    rows={3}
                    className="w-full px-4 py-3 rounded-2xl bg-muted text-sm font-medium text-foreground outline-none focus:ring-2 focus:ring-primary/30 transition-shadow placeholder:text-muted-foreground placeholder:font-normal resize-none"
                  />
                </div>

                <div className="flex gap-3 mb-5">
                  <Button variant="outline" onClick={onClose}
                    className="flex-1 h-13 rounded-2xl border-2 border-border text-muted-foreground font-bold">
                    {t("skip")}
                  </Button>
                  <Button onClick={submit} disabled={loading || rating === 0 || !selectedBuyer}
                    className="flex-[2] h-13 rounded-2xl btn-lavender font-bold disabled:opacity-40">
                    {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <><Star className="h-4 w-4 mr-1.5" />{t("rv_submit")}</>}
                  </Button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </>
  );
}
