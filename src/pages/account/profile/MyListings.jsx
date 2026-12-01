// Profile → My listings: the member's own listings with sold / available /
// delete actions.

import { Package, ShoppingBag, ChevronRight, CheckCircle2, Trash2, Tag, Pencil, Eye, Heart } from "lucide-react";
import { useLocation } from "wouter";
import { useEffect, useState, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { api } from "@/lib/api";
import { useToast } from "@/hooks/useToast";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/hooks/useAuth";
import { payNow } from "@/lib/payNow";
import ConfirmModal from "@/components/ConfirmModal";
import { getThumbUrl } from "@/lib/imageUtils";
import Price from "@/components/Price";
import { BuyerReviewModal } from "@/pages/account/profile/BuyerReviewModal";

// ── My Listings Panel ──────────────────────────────────────────────────────────
export function MyListings() {
  const { t, i18n } = useTranslation();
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
  const { payments } = useAuth();
  const [payingId, setPayingId] = useState(null);
  const payExtra = async (l) => {
    setPayingId(l.id);
    try { await payNow("extra_listing", l.id); }
    catch (err) { toast({ title: t("err_generic"), description: err.message, variant: "destructive" }); setPayingId(null); }
  };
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
          className="px-6 py-3 rounded-2xl btn-lavender font-bold text-sm hover:opacity-90 transition-opacity"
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
              ? "bg-primary text-primary-foreground shadow-sm"
              : "bg-muted text-muted-foreground hover:bg-muted/80"
          }`}
        >
          {t("ml_tab_active")}{activeListings.length > 0 && ` (${activeListings.length})`}
        </button>
        <button
          onClick={() => setTab("sold")}
          className={`flex-1 py-2 rounded-2xl text-sm font-extrabold transition-all ${
            tab === "sold"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "bg-muted text-muted-foreground hover:bg-muted/80"
          }`}
        >
          {t("ml_tab_sold")}{soldListings.length > 0 && ` (${soldListings.length})`}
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
                + {t("createOne")}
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
                        className="h-full w-full bg-gradient-to-br from-lavender-soft to-info-soft items-center justify-center"
                        style={{ display: img ? "none" : "flex" }}
                      >
                        <Tag className="h-5 w-5 text-primary/40" />
                      </div>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-extrabold text-sm text-foreground line-clamp-1 leading-tight">{l.title}</p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        {l.awaiting_payment ? (
                          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-info-soft text-info-ink" data-testid={`awaiting-${l.id}`}>{t("pay_waiting")}</span>
                        ) : (
                          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-green-100 text-green-700">{t("pr_active")}</span>
                        )}
                        {l.price && l.is_for_sale && (
                          <span className="text-xs font-bold text-primary"><Price value={l.price} /></span>
                        )}
                        {l.rent_price && l.is_for_rent && (
                          <span className="text-xs font-bold text-secondary"><Price value={l.rent_price} />{t("perDay")}</span>
                        )}
                      </div>
                      <ListingStats listing={l} />
                    </div>
                    <div className="flex flex-col gap-1.5 shrink-0" onClick={e => e.stopPropagation()}>
                      {l.awaiting_payment && payments?.enabled && (
                        <button
                          onClick={() => payExtra(l)}
                          disabled={payingId === l.id}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-gold text-on-pastel text-[11px] font-black hover:brightness-95 transition-colors whitespace-nowrap disabled:opacity-50"
                          data-testid={`pay-${l.id}`}
                        >
                          {t("pay_extra_btn", { price: payments.products.extra_listing.amount })}
                        </button>
                      )}
                      {!l.awaiting_payment && (
                      <button
                        onClick={() => handleMarkSold(l)}
                        disabled={markingSoldId === l.id}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-green-50 text-green-700 text-[11px] font-bold hover:bg-green-100 transition-colors whitespace-nowrap disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        {t("pr_btn_mark_sold")}
                      </button>
                      )}
                      <button
                        onClick={() => setLocation(`/sell/${l.id}`)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-primary/10 text-primary text-[11px] font-bold hover:bg-primary/15 transition-colors"
                        data-testid={`edit-${l.id}`}
                      >
                        <Pencil className="h-3 w-3" />
                        {t("sl_edit_btn")}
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
                const soldDate = l.sold_at ? new Date(l.sold_at).toLocaleDateString(i18n.language === "en" ? "en-GB" : "ka-GE", { day: "numeric", month: "short", year: "numeric" }) : null;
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
                        className="h-full w-full bg-muted items-center justify-center"
                        style={{ display: img ? "none" : "flex" }}
                      >
                        <Tag className="h-5 w-5 text-muted-foreground" />
                      </div>
                      <div className="absolute inset-0 bg-black/20 flex items-center justify-center">
                        <span className="text-[9px] font-black text-white bg-black/50 px-1.5 py-0.5 rounded-full tracking-wider">{t("soldLabel")}</span>
                      </div>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-extrabold text-sm text-foreground line-clamp-1 leading-tight">{l.title}</p>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-muted text-muted-foreground">{t("pr_sold")}</span>
                        {l.price && l.is_for_sale && (
                          <span className="text-xs font-bold text-muted-foreground line-through"><Price value={l.price} /></span>
                        )}
                      </div>
                      {soldDate && (
                        <p className="text-[10px] text-muted-foreground font-medium mt-0.5">{soldDate}</p>
                      )}
                      <ListingStats listing={l} />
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

// How a listing is doing: views and hearts (how many members saved it).
// Only the seller sees the views; the heart count is public, like Vinted.
function ListingStats({ listing }) {
  const { t } = useTranslation();
  return (
    <div className="mt-1 flex items-center gap-3 text-[12px] font-bold text-muted-foreground" data-testid={`stats-${listing.id}`}>
      <span className="flex items-center gap-1" title={t("stats_views", { count: Number(listing.views) || 0 })}>
        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="sr-only">{t("stats_views", { count: Number(listing.views) || 0 })}</span>
        <span aria-hidden="true">{Number(listing.views) || 0}</span>
      </span>
      <span className="flex items-center gap-1" title={t("stats_hearts", { count: Number(listing.favorited_count) || 0 })}>
        <Heart className="h-3.5 w-3.5 text-blush-ink" aria-hidden="true" />
        <span className="sr-only">{t("stats_hearts", { count: Number(listing.favorited_count) || 0 })}</span>
        <span aria-hidden="true">{Number(listing.favorited_count) || 0}</span>
      </span>
    </div>
  );
}
