import {
  Settings, LogOut, Package, Star, ShoppingBag, Heart, ChevronRight,
  Wallet, ArrowDownToLine, CheckCircle2, Trash2, Tag, X, Loader2,
  AlertCircle, TrendingUp, ShieldCheck, ScrollText, User, Search, MapPin
} from "lucide-react";
import HeaderControls from "@/components/HeaderControls";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useLocation } from "wouter";
import { useEffect, useState, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { api } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "react-i18next";
import VerifiedBadge from "@/components/VerifiedBadge";
import ConfirmModal from "@/components/ConfirmModal";
import { getThumbUrl } from "@/lib/imageUtils";
import Price, { LariMark, LariAdornment } from "@/components/Price";

// ── Buyer Review Modal — seller rates the buyer after a sale ──────────────────
function BuyerReviewModal({ listing, onClose, onSubmitted }) {
  const { t } = useTranslation();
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

  const labels = ["", "Poor", "Fair", "Good", "Great", "Excellent"];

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
                <div className="h-20 w-20 rounded-full bg-amber-50 flex items-center justify-center mb-4">
                  <Star className="h-10 w-10 text-amber-400 fill-amber-400" />
                </div>
                <h3 className="text-2xl font-black text-foreground mb-2">{t("pr_review_saved")}</h3>
                <p className="text-muted-foreground font-medium">
                  {t("rv_you_rated")} <span className="text-foreground font-extrabold">@{selectedBuyer?.username}</span> {t("pr_as_buyer")}
                </p>
                <Button onClick={onClose}
                  className="mt-8 w-full h-14 rounded-2xl bg-gradient-to-r from-cta-from to-cta-to text-white font-bold text-base">
                  Done
                </Button>
              </motion.div>
            ) : (
              <motion.div key="rv-form" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <div className="flex items-start justify-between mb-5">
                  <div>
                    <h3 className="text-2xl font-black text-foreground">{t("pr_rate_buyer")}</h3>
                    <p className="text-sm text-muted-foreground font-medium mt-0.5 line-clamp-1">{listing.title}</p>
                  </div>
                  <button onClick={onClose} className="h-9 w-9 rounded-full bg-muted flex items-center justify-center shrink-0">
                    <X className="h-4 w-4 text-muted-foreground" />
                  </button>
                </div>

                {/* Buyer selection */}
                <div className="mb-5">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-widest mb-2 block">
                    Who bought this?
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
                        Or search for another user:
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground font-medium mb-2">
                      No messages found for this listing. Search by username:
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
                      <motion.button key={s} whileTap={{ scale: 0.85 }}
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
                        className="text-sm font-extrabold text-amber-500">
                        {labels[hovered || rating]}
                      </motion.p>
                    )}
                  </AnimatePresence>
                </div>

                {/* Comment */}
                <div className="mb-5">
                  <label className="text-xs font-bold text-muted-foreground uppercase tracking-widest mb-2 block">
                    Comment (optional)
                  </label>
                  <textarea
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder={t("pr_placeholder_buyer")}
                    rows={3}
                    className="w-full px-4 py-3 rounded-2xl bg-muted text-sm font-medium text-foreground outline-none focus:ring-2 focus:ring-primary/30 transition-shadow placeholder:text-muted-foreground/50 placeholder:font-normal resize-none"
                  />
                </div>

                <div className="flex gap-3 mb-5">
                  <Button variant="outline" onClick={onClose}
                    className="flex-1 h-13 rounded-2xl border-2 border-border text-muted-foreground font-bold">
                    Skip
                  </Button>
                  <Button onClick={submit} disabled={loading || rating === 0 || !selectedBuyer}
                    className="flex-[2] h-13 rounded-2xl bg-gradient-to-r from-amber-400 to-orange-400 text-white font-bold shadow-md hover:opacity-90 disabled:opacity-40">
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

// ── My Listings Panel ──────────────────────────────────────────────────────────
function MyListings({ onSold }) {
  const { t } = useTranslation();
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("active");
  const [reviewListing, setReviewListing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  // Double-click lock for "Sold" (the ref acts instantly, before re-render).
  const markSoldBusy = useRef(false);
  const [markingSoldId, setMarkingSoldId] = useState(null);
  const { toast } = useToast();
  const [, setLocation] = useLocation();

  const fetchMyListings = () => {
    setLoading(true);
    api.listings.me()
      .then((data) => setListings(data || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchMyListings();
    window.addEventListener("kosmeo:listingChanged", fetchMyListings);
    return () => window.removeEventListener("kosmeo:listingChanged", fetchMyListings);
  }, []);

  const handleMarkSold = async (listing) => {
    // One request at a time: a double click used to show an error after the
    // first click had already worked.
    if (markSoldBusy.current) return;
    markSoldBusy.current = true;
    setMarkingSoldId(listing.id);
    try {
      await api.listings.markSold(listing.id);
      setListings((prev) =>
        prev.map((l) => l.id === listing.id ? { ...l, status: "sold", is_active: false, sold_at: new Date().toISOString() } : l)
      );
      window.dispatchEvent(new Event("kosmeo:listingChanged"));
      const salePrice = Number(listing.price || listing.rent_price || 0);
      if (salePrice > 0 && onSold) onSold(salePrice);
      toast({ title: t("pr_marked_sold"), description: t("pr_rate_buyer_trust") });
      setReviewListing(listing);
    } catch (err) {
      toast({ title: t("err_generic"), description: err.message, variant: "destructive" });
    } finally {
      markSoldBusy.current = false;
      setMarkingSoldId(null);
    }
  };

  const handleDelete = (id) => setDeleteTarget(id);

  const handleConfirmDelete = async () => {
    const id = deleteTarget;
    if (!id) return;
    setIsDeleting(true);
    try {
      await api.listings.delete(id);
      setListings((prev) => prev.filter((l) => l.id !== id));
      window.dispatchEvent(new Event("kosmeo:listingChanged"));
      toast({ title: t("listingDeleted") });
      setDeleteTarget(null);
    } catch (err) {
      toast({ title: t("err_generic"), description: err.message, variant: "destructive" });
    } finally {
      setIsDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-3">
        {[1, 2].map((i) => (
          <div key={i} className="h-24 w-full bg-muted rounded-3xl animate-pulse" />
        ))}
      </div>
    );
  }

  const activeListings = listings.filter(l => l.status === "active");
  const soldListings = listings.filter(l => l.status === "sold");

  if (listings.length === 0) {
    return (
      <div className="flex flex-col items-center py-10 text-center">
        <div className="h-16 w-16 rounded-3xl bg-primary/10 flex items-center justify-center mb-3">
          <Package className="h-7 w-7 text-primary" />
        </div>
        <p className="font-extrabold text-foreground mb-1">{t("noListingsYet")}</p>
        <p className="text-sm text-muted-foreground mb-4">{t("startSelling")}</p>
        <button
          onClick={() => setLocation("/sell")}
          className="px-6 py-3 rounded-2xl bg-gradient-to-r from-cta-from to-cta-to text-white font-bold text-sm shadow-md hover:opacity-90 transition-opacity"
        >
          {t("createListing")}
        </button>
      </div>
    );
  }

  return (
    <div>
      {/* Tabs */}
      <div className="flex gap-2 mb-4">
        <button
          onClick={() => setTab("active")}
          className={`flex-1 py-2 rounded-2xl text-sm font-extrabold transition-all ${
            tab === "active"
              ? "bg-primary text-white shadow-sm"
              : "bg-muted text-muted-foreground hover:bg-muted/80"
          }`}
        >
          Active{activeListings.length > 0 && ` (${activeListings.length})`}
        </button>
        <button
          onClick={() => setTab("sold")}
          className={`flex-1 py-2 rounded-2xl text-sm font-extrabold transition-all ${
            tab === "sold"
              ? "bg-amber-500 text-white shadow-sm"
              : "bg-muted text-muted-foreground hover:bg-muted/80"
          }`}
        >
          Sold{soldListings.length > 0 && ` (${soldListings.length})`}
        </button>
      </div>

      {/* Active listings */}
      {tab === "active" && (
        <div className="space-y-3">
          {activeListings.length === 0 ? (
            <div className="flex flex-col items-center py-8 text-center">
              <Package className="h-8 w-8 text-muted-foreground/40 mb-2" />
              <p className="text-sm font-bold text-muted-foreground">{t("pr_no_active")}</p>
              <button
                onClick={() => setLocation("/sell")}
                className="mt-3 px-5 py-2 rounded-2xl bg-primary/10 text-primary text-sm font-bold hover:bg-primary/20 transition-colors"
              >
                + Create one
              </button>
            </div>
          ) : (
            <AnimatePresence mode="popLayout">
              {activeListings.map((l, i) => {
                const img = getThumbUrl(l.images?.[0] ?? null);
                return (
                  <motion.div
                    key={l.id}
                    layout
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: -30 }}
                    transition={{ delay: i * 0.04 }}
                    className="flex items-center gap-3 bg-card rounded-3xl card-shadow p-3 cursor-pointer hover:shadow-md transition-shadow"
                    onClick={() => setLocation(`/item/${l.id}`)}
                  >
                    <div className="h-18 w-16 shrink-0 rounded-2xl overflow-hidden bg-muted">
                      {img ? (
                        <img
                          src={img}
                          alt={l.title}
                          className="h-full w-full object-cover"
                          onError={(e) => { e.target.style.display = "none"; const ph = e.target.nextElementSibling; if (ph) ph.style.display = "flex"; }}
                        />
                      ) : null}
                      <div
                        className="h-full w-full bg-gradient-to-br from-primary/10 to-secondary/10 items-center justify-center"
                        style={{ display: img ? "none" : "flex" }}
                      >
                        <Tag className="h-5 w-5 text-primary/40" />
                      </div>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-extrabold text-sm text-foreground line-clamp-1 leading-tight">{l.title}</p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-green-100 text-green-700">{t("pr_active")}</span>
                        {l.price && l.is_for_sale && (
                          <span className="text-xs font-bold text-primary"><Price value={l.price} /></span>
                        )}
                        {l.rent_price && l.is_for_rent && (
                          <span className="text-xs font-bold text-secondary"><Price value={l.rent_price} />{t("perDay")}</span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col gap-1.5 shrink-0" onClick={e => e.stopPropagation()}>
                      <button
                        onClick={() => handleMarkSold(l)}
                        disabled={markingSoldId === l.id}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-green-50 text-green-700 text-[11px] font-bold hover:bg-green-100 transition-colors whitespace-nowrap disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        {t("pr_btn_mark_sold")}
                      </button>
                      <button
                        onClick={() => handleDelete(l.id)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-red-50 text-red-500 text-[11px] font-bold hover:bg-red-100 transition-colors"
                      >
                        <Trash2 className="h-3 w-3" />
                        {t("pr_btn_delete")}
                      </button>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          )}
        </div>
      )}

      {/* Sold listings */}
      {tab === "sold" && (
        <div className="space-y-3">
          {soldListings.length === 0 ? (
            <div className="flex flex-col items-center py-8 text-center">
              <ShoppingBag className="h-8 w-8 text-muted-foreground/40 mb-2" />
              <p className="text-sm font-bold text-muted-foreground">{t("pr_no_sold")}</p>
              <p className="text-xs text-muted-foreground mt-1">{t("pr_sold_appear")}</p>
            </div>
          ) : (
            <AnimatePresence mode="popLayout">
              {soldListings.map((l, i) => {
                const img = getThumbUrl(l.images?.[0] ?? null);
                const soldDate = l.sold_at ? new Date(l.sold_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null;
                return (
                  <motion.div
                    key={l.id}
                    layout
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: -30 }}
                    transition={{ delay: i * 0.04 }}
                    className="flex items-center gap-3 bg-card rounded-3xl card-shadow p-3 cursor-pointer hover:shadow-md transition-shadow active:scale-[0.98]"
                    onClick={() => setLocation(`/item/${l.id}`)}
                  >
                    <div className="h-18 w-16 shrink-0 rounded-2xl overflow-hidden bg-muted relative">
                      {img ? (
                        <img
                          src={img}
                          alt={l.title}
                          className="h-full w-full object-cover opacity-80"
                          onError={(e) => { e.target.style.display = "none"; const ph = e.target.nextElementSibling; if (ph) ph.style.display = "flex"; }}
                        />
                      ) : null}
                      <div
                        className="h-full w-full bg-gradient-to-br from-amber-50 to-orange-50 items-center justify-center"
                        style={{ display: img ? "none" : "flex" }}
                      >
                        <Tag className="h-5 w-5 text-amber-400/60" />
                      </div>
                      <div className="absolute inset-0 bg-black/20 flex items-center justify-center">
                        <span className="text-[9px] font-black text-white bg-black/50 px-1.5 py-0.5 rounded-full tracking-wider">SOLD</span>
                      </div>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-extrabold text-sm text-foreground line-clamp-1 leading-tight">{l.title}</p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">{t("pr_sold")}</span>
                        {l.price && l.is_for_sale && (
                          <span className="text-xs font-bold text-muted-foreground line-through"><Price value={l.price} /></span>
                        )}
                      </div>
                      {soldDate && (
                        <p className="text-[10px] text-muted-foreground font-medium mt-0.5">{soldDate}</p>
                      )}
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                  </motion.div>
                );
              })}
            </AnimatePresence>
          )}
        </div>
      )}

      {/* Buyer review modal — appears after marking sold */}
      <AnimatePresence>
        {reviewListing && (
          <BuyerReviewModal
            listing={reviewListing}
            onClose={() => setReviewListing(null)}
            onSubmitted={() => setTimeout(() => setReviewListing(null), 2500)}
          />
        )}
      </AnimatePresence>

      {/* Delete listing confirmation */}
      <ConfirmModal
        open={!!deleteTarget}
        variant="destructive"
        title={t("deleteListingTitle", "Delete Listing?")}
        description={t("deleteListingDescription", "Are you sure you want to delete this listing? This action cannot be undone.")}
        confirmLabel={t("deleteListing", "Delete Listing")}
        loading={isDeleting}
        onCancel={() => { if (!isDeleting) setDeleteTarget(null); }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}

// ── Main Profile Page ──────────────────────────────────────────────────────────
export default function Profile() {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const [balance, setBalance] = useState(Number(user?.balance || 0));
  const [listingsOpen, setListingsOpen] = useState(false);
  const [balanceLoading, setBalanceLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    api.wallet.balance()
      .then((data) => setBalance(Number(data.balance || 0)))
      .catch(() => setBalance(Number(user.balance || 0)))
      .finally(() => setBalanceLoading(false));
  }, [user]);

  if (!user) return null;

  const initial = user.username ? user.username.slice(0, 2).toUpperCase() : "U";

  const handleLogout = () => {
    logout();
    setLocation("/login");
  };

  const section1Items = [
    {
      title: t("wishlistLabel"),
      icon: Heart,
      color: "bg-secondary/10 text-secondary",
      href: "/wishlist",
    },
    {
      title: t("reviewsCount"),
      icon: Star,
      count: user.review_count || null,
      color: "bg-yellow-100 text-yellow-600",
      href: null,
    },
  ];

  const section2Items = [
    {
      title: t("safetyGuideLabel"),
      icon: ShieldCheck,
      color: "bg-green-100 text-green-600",
      href: "/terms",
    },
    {
      title: t("termsLabel"),
      icon: ScrollText,
      color: "bg-blue-100 text-blue-600",
      href: "/terms?tab=terms",
    },
  ];

  const section3Items = [
    {
      title: t("settingsLabel"),
      icon: Settings,
      color: "bg-muted text-muted-foreground",
      href: "/settings",
    },
  ];

  return (
    <div className="flex flex-col min-h-full bg-background pb-28">

      {/* Header */}
      <div className="sticky top-0 z-30 bg-card/95 backdrop-blur-xl pt-14 pb-4 px-5 max-[399px]:px-4 flex justify-between items-center gap-2 border-b border-border/20">
        <h1 className="text-3xl max-[399px]:text-2xl max-[379px]:text-xl max-[339px]:text-base font-black text-foreground min-w-0 truncate">{t("profile")}</h1>
        <HeaderControls variant="settings" />
      </div>

      <div className="p-4 pt-6 flex flex-col gap-5 md:max-w-3xl md:mx-auto md:w-full">

        {/* Profile Card */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-card rounded-[2.5rem] overflow-hidden card-shadow"
        >
          <div className="h-28 pastel-gradient" />
          <div className="flex flex-col items-center -mt-14 pb-6 px-6">
            <Avatar className="h-28 w-28 border-4 border-white shadow-xl">
              <AvatarImage src={user.avatar_url} />
              <AvatarFallback className="bg-gradient-to-br from-cta-from to-cta-to text-white text-3xl font-black">
                {initial}
              </AvatarFallback>
            </Avatar>
            <h2 className="text-2xl font-black mt-3 text-foreground flex items-center gap-1.5">
              @{user.username}
              {user.is_verified && <VerifiedBadge size={18} />}
            </h2>
            {user.location && (
              <p className="text-sm text-muted-foreground font-medium mt-0.5 flex items-center gap-1 justify-center"><MapPin className="h-3.5 w-3.5 text-primary shrink-0" />{user.location}</p>
            )}
            <p className="text-sm font-medium text-center mt-2 max-w-[260px] text-muted-foreground leading-relaxed">
              {user.bio || t("pr_no_bio")}
            </p>

            {/* Stats — Seller Rating | Sales | Buyer Rating */}
            <div className="flex w-full justify-around mt-5 pt-5 border-t border-border/30">
              <div className="flex flex-col items-center">
                <span className="text-xl font-black text-foreground">
                  {user.rating ? Number(user.rating).toFixed(1) : t("pr_new")}
                </span>
                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mt-0.5">
                  {t("pr_seller_star")}
                </span>
                <span className="text-[9px] text-muted-foreground/70">
                  {t("pr_reviews_count", { count: user.review_count || 0 })}
                </span>
              </div>
              <div className="flex flex-col items-center">
                <span className="text-xl font-black text-foreground">{user.sales_count || 0}</span>
                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mt-0.5">
                  {t("salesLabel")}
                </span>
              </div>
              <div className="flex flex-col items-center">
                <span className="text-xl font-black text-foreground">
                  {user.buyer_rating ? Number(user.buyer_rating).toFixed(1) : t("pr_new")}
                </span>
                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mt-0.5">
                  {t("pr_buyer_star")}
                </span>
                <span className="text-[9px] text-muted-foreground/70">
                  {t("pr_reviews_count", { count: user.buyer_review_count || 0 })}
                </span>
              </div>
            </div>
          </div>
        </motion.div>

        {/* Edit Profile */}
        <button
          onClick={() => setLocation("/settings")}
          className="w-full h-12 rounded-2xl border-2 border-primary/30 text-primary font-bold text-sm hover:bg-primary/5 transition-colors flex items-center justify-center gap-2"
        >
          <Settings className="h-4 w-4" />
          {t("editProfileSettings")}
        </button>

        {/* Wallet Card */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.08 }}
          className="bg-gradient-to-br from-cta-from to-cta-to rounded-[2rem] p-5 text-white shadow-[0_8px_24px_rgba(124,58,237,0.3)] overflow-hidden relative"
        >
          <div className="absolute -right-8 -top-8 h-36 w-36 rounded-full bg-white/10 pointer-events-none" />
          <div className="absolute -right-2 bottom-0 h-20 w-20 rounded-full bg-white/5 pointer-events-none" />
          <div className="flex items-start justify-between relative">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <TrendingUp className="h-4 w-4 text-white/70" />
                <p className="text-xs font-bold text-white/70 uppercase tracking-widest">{t("earnings")} (<LariMark className="!ml-0" />)</p>
              </div>
              {balanceLoading ? (
                <div className="h-10 w-28 bg-white/20 rounded-xl animate-pulse mt-1" />
              ) : (
                <p className="text-4xl font-black tracking-tight mt-1"><Price value={balance} decimals={2} /></p>
              )}
              <p className="text-xs text-white/60 font-medium mt-1.5">{t("pr_total_traded")}</p>
            </div>
            <div className="flex items-center gap-1.5 bg-white/10 rounded-2xl px-3 py-2">
              <TrendingUp className="h-4 w-4 text-white/80" />
              <span className="text-xs font-bold text-white/80 whitespace-nowrap">{t("pr_sales_count", { count: user.sales_count || 0 })}</span>
            </div>
          </div>
          <div className="mt-5 flex items-center justify-between bg-white/10 rounded-2xl px-4 py-3">
            <div className="text-center">
              <p className="text-lg font-black text-white">{user.sales_count || 0}</p>
              <p className="text-[10px] font-bold text-white/60 uppercase tracking-wide">{t("salesLabel")}</p>
            </div>
            <div className="w-px h-8 bg-white/20" />
            <div className="text-center">
              <p className="text-lg font-black text-white"><Price value={balance > 0 ? balance : 0} /></p>
              <p className="text-[10px] font-bold text-white/60 uppercase tracking-wide">{t("pr_earned")}</p>
            </div>
            <div className="w-px h-8 bg-white/20" />
            <div className="text-center flex flex-col items-center">
              <p className="text-lg font-black text-white">
                {balance >= 500 ? "🥇" : balance >= 100 ? "🥈" : "🥉"}
              </p>
              <p className="text-[10px] font-bold text-white/60 uppercase tracking-wide">{t("pr_rank")}</p>
            </div>
          </div>
          {balance <= 0 && (
            <p className="text-center text-[10px] text-white/50 mt-2 font-medium">
              {t("pr_track_hint")}
            </p>
          )}
          {/* Withdrawals are switched off on the server for now (it answers
              "not available yet"), so the card says so instead of offering a form. */}
          <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-white/70 mt-3 font-semibold" data-testid="withdraw-coming-soon">
            <ArrowDownToLine className="h-3.5 w-3.5" />
            {t("pr_withdraw_soon")}
          </p>
        </motion.div>

        {/* My Listings */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.12 }}
          className="bg-card rounded-[2rem] card-shadow overflow-hidden"
        >
          <button
            onClick={() => setListingsOpen((v) => !v)}
            className="w-full flex items-center justify-between px-5 py-4 hover:bg-muted/30 transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="h-11 w-11 rounded-2xl bg-primary/10 flex items-center justify-center">
                <Package className="h-5 w-5 text-primary" />
              </div>
              <span className="font-extrabold text-base text-foreground">{t("myListings")}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={(e) => { e.stopPropagation(); setLocation("/sell"); }}
                className="px-3 py-1.5 rounded-xl bg-primary/10 text-primary text-xs font-black hover:bg-primary/20 transition-colors"
              >
                {t("pr_new_listing")}
              </button>
              <motion.div animate={{ rotate: listingsOpen ? 90 : 0 }} transition={{ duration: 0.2 }}>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </motion.div>
            </div>
          </button>

          <AnimatePresence>
            {listingsOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.25 }}
                className="overflow-hidden"
              >
                <div className="px-4 pb-4">
                  <MyListings onSold={(price) => setBalance((b) => b + price)} />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>

        {/* Section 1: Listings & Reviews */}
        <div className="flex flex-col gap-3">
          {section1Items.map((item, idx) => {
            const Icon = item.icon;
            return (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.14 + idx * 0.05 }}
                onClick={() => item.href && setLocation(item.href)}
                className={`flex items-center justify-between p-5 bg-card rounded-3xl card-shadow transition-all ${
                  item.href ? "cursor-pointer hover:-translate-y-0.5 active:scale-[0.98]" : "opacity-60 cursor-default"
                }`}
              >
                <div className="flex items-center gap-4">
                  <div className={`h-12 w-12 rounded-2xl flex items-center justify-center ${item.color}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="font-extrabold text-base text-foreground">{item.title}</span>
                </div>
                <div className="flex items-center gap-2">
                  {item.count != null && item.count > 0 && (
                    <span className="bg-primary/10 text-primary text-xs font-black px-3 py-1.5 rounded-full">
                      {item.count}
                    </span>
                  )}
                  {item.href && <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                </div>
              </motion.div>
            );
          })}
        </div>

        <div className="flex items-center gap-3 px-1">
          <div className="flex-1 h-px bg-border/50" />
        </div>

        {/* Section 2: Safety & Legal */}
        <div className="flex flex-col gap-3">
          {section2Items.map((item, idx) => {
            const Icon = item.icon;
            return (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.24 + idx * 0.05 }}
                onClick={() => setLocation(item.href)}
                className="flex items-center justify-between p-5 bg-card rounded-3xl card-shadow cursor-pointer hover:-translate-y-0.5 active:scale-[0.98] transition-all"
              >
                <div className="flex items-center gap-4">
                  <div className={`h-12 w-12 rounded-2xl flex items-center justify-center ${item.color}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="font-extrabold text-base text-foreground">{item.title}</span>
                </div>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </motion.div>
            );
          })}
        </div>

        <div className="flex items-center gap-3 px-1">
          <div className="flex-1 h-px bg-border/50" />
        </div>

        {/* Section 3: Settings */}
        <div className="flex flex-col gap-3">
          {section3Items.map((item, idx) => {
            const Icon = item.icon;
            return (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.34 + idx * 0.05 }}
                onClick={() => setLocation(item.href)}
                className="flex items-center justify-between p-5 bg-card rounded-3xl card-shadow cursor-pointer hover:-translate-y-0.5 active:scale-[0.98] transition-all"
              >
                <div className="flex items-center gap-4">
                  <div className={`h-12 w-12 rounded-2xl flex items-center justify-center ${item.color}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="font-extrabold text-base text-foreground">{item.title}</span>
                </div>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </motion.div>
            );
          })}
        </div>

        {/* Log out */}
        <Button
          onClick={handleLogout}
          variant="outline"
          className="w-full h-14 rounded-2xl border-none bg-red-50 text-red-500 hover:bg-red-100 hover:text-red-600 font-bold text-base card-shadow mt-1"
        >
          <LogOut className="h-5 w-5 mr-2.5" />
          {t("logout")}
        </Button>
      </div>

    </div>
  );
}
