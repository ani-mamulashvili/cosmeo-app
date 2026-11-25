import { useParams, Link, useLocation } from "wouter";
import {
  ChevronLeft, Share2, Heart, ShieldCheck, MapPin, Eye, Star, MessageCircle, Calendar, Tag, Pencil, ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useToast } from "@/hooks/useToast";
import { motion, AnimatePresence } from "framer-motion";
import { useState, useEffect, useRef } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { useTranslation } from "react-i18next";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import VerifiedBadge from "@/components/VerifiedBadge";
import ConfirmModal from "@/components/ConfirmModal";
import Price from "@/components/Price";
import AccountTypeBadge from "@/components/AccountTypeBadge";
import MemberSince from "@/components/MemberSince";
import { ImageGallery } from "@/pages/marketplace/item/ImageGallery";
import { CONDITION_KEYS, labelFor } from "@/pages/marketplace/item/detailParts";
import { SellerReviewModal } from "@/pages/marketplace/item/SellerReviewModal";
import { ListingDetails } from "@/pages/marketplace/item/ListingDetails";
import { QuickChat } from "@/pages/marketplace/item/QuickChat";

export default function ItemDetail() {
  const { t, i18n } = useTranslation();
  const { id } = useParams();
  const { toast } = useToast();
  const { user } = useAuth();
  const [, setLocation] = useLocation();

  const [listing, setListing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isLiked, setIsLiked] = useState(false);

  const [rateSellerOpen, setRateSellerOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  // Double-click locks (refs act instantly, before the next render).
  const soldBusy = useRef(false);
  const likeBusy = useRef(false);
  const [soldPending, setSoldPending] = useState(false);

  useEffect(() => {
    async function fetchListing() {
      try {
        setLoading(true);
        const data = await api.listings.get(id);
        setListing(data);
        setIsLiked(data.is_favorited || false);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }
    if (id) fetchListing();
  }, [id]);

  if (loading) {
    return (
      <div className="min-h-full bg-background animate-pulse">
        <div className="mx-auto w-full max-w-6xl px-4 pt-4 lg:px-8 lg:pt-8">
          <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] lg:gap-10">
            <div className="w-full aspect-square sm:aspect-[4/5] rounded-3xl bg-muted" />
            <div className="mt-5 lg:mt-0 space-y-4">
              <div className="h-8 bg-muted rounded-full w-2/3" />
              <div className="h-4 bg-muted rounded-full w-1/2" />
              <div className="h-24 bg-muted rounded-3xl w-full" />
              <div className="h-14 bg-muted rounded-2xl w-full" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error || !listing) {
    return <div className="p-8 text-center text-foreground font-bold">{t("itemNotFound")}</div>;
  }

  const isOwner = !!(user && listing && user.id === listing.seller_id);

  const handleShare = async () => {
    const url = `${window.location.origin}/item/${id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: listing.title, url });
      } else {
        await navigator.clipboard.writeText(url);
        toast({ title: t("linkCopied") });
      }
    } catch {
      try {
        await navigator.clipboard.writeText(url);
        toast({ title: t("linkCopied") });
      } catch {
        toast({ title: t("linkCopyFailed"), variant: "destructive" });
      }
    }
  };

  const handleDelete = () => setDeleteConfirmOpen(true);

  const handleConfirmDelete = async () => {
    setIsDeleting(true);
    try {
      await api.listings.delete(id);
      window.dispatchEvent(new Event("kosmeo:listingChanged"));
      toast({ title: t("listingDeleted") });
      setDeleteConfirmOpen(false);
      setLocation("/profile");
    } catch (err) {
      toast({ title: t("err_generic"), description: err.message, variant: "destructive" });
      setIsDeleting(false);
    }
  };

  const handleToggleSold = async () => {
    // One request at a time: a double click used to send "sold" and then
    // "available", putting the listing straight back on sale.
    if (soldBusy.current) return;
    soldBusy.current = true;
    setSoldPending(true);
    const isSold = listing.status === "sold";
    setListing(prev => ({ ...prev, status: isSold ? "active" : "sold", is_active: isSold }));
    try {
      if (isSold) {
        await api.listings.markAvailable(id);
        window.dispatchEvent(new Event("kosmeo:listingChanged"));
        toast({ title: t("markedAsAvailable") });
      } else {
        await api.listings.markSold(id);
        window.dispatchEvent(new Event("kosmeo:listingChanged"));
        toast({ title: t("markedAsSold") });
      }
    } catch (err) {
      setListing(prev => ({ ...prev, status: isSold ? "sold" : "active", is_active: !isSold }));
      const description = err.message === "listing_limit_reached"
        ? t("listingLimitBody")
        : err.message;
      toast({ title: t("error"), description, variant: "destructive" });
    } finally {
      soldBusy.current = false;
      setSoldPending(false);
    }
  };

  const handleLikeToggle = async () => {
    if (!user) {
      toast({ title: t("id_sign_in_to_save"), description: t("id_need_account_wishlist") });
      setLocation("/login");
      return;
    }
    // One request at a time, so fast clicks can't leave the heart showing
    // the opposite of what was saved.
    if (likeBusy.current) return;
    likeBusy.current = true;
    const newLiked = !isLiked;
    setIsLiked(newLiked);
    try {
      if (newLiked) {
        await api.favorites.add(listing.id);
        toast({ title: t("id_saved"), description: listing.title });
      } else {
        await api.favorites.remove(listing.id);
        toast({ title: t("id_removed"), description: listing.title });
      }
    } catch (err) {
      setIsLiked(!newLiked);
      toast({ title: t("err_generic"), description: err.message, variant: "destructive" });
    } finally {
      likeBusy.current = false;
    }
  };


  const openChat = async () => {
    if (!user) {
      toast({ title: t("id_sign_in_to_chat"), description: t("id_need_account_chat") });
      setLocation("/login");
      return;
    }
    if (listing.seller_id === user.id) {
      toast({ title: t("id_your_listing"), description: t("id_cant_message_self") });
      return;
    }
    setChatOpen(true);
  };

  const images = listing.images && listing.images.length > 0 ? listing.images : [];
  const sellerInitial = listing.seller_username ? listing.seller_username.slice(0, 2).toUpperCase() : "U";
  const isSold = listing.status === "sold";
  const description = listing.description || "";
  // Categories are stored as codes ("outfit", "wig", …) with names cat_<code>.
  const categoryName = listing.category ? t(`cat_${listing.category}`, { defaultValue: listing.category }) : null;

  // ── Shared CTA block — rendered once in the sticky right panel, used on
  // both mobile (flows right after the gallery) and desktop (sticky sidebar).
  const ctaBlock = isOwner ? (
    <div className="flex flex-col gap-3">
    {!isSold && (
      <Button
        variant="outline"
        className="w-full h-12 rounded-2xl border-2 border-primary/40 text-primary font-black text-sm hover:bg-primary/5"
        onClick={() => setLocation(`/sell/${listing.id}`)}
        data-testid="btn-edit-listing"
      >
        <Pencil className="h-4 w-4 mr-1.5" />
        {t("sl_edit_btn")}
      </Button>
    )}
    <div className="flex gap-3">
      <Button
        variant="outline"
        className={`flex-1 h-14 rounded-2xl border-2 font-bold transition-colors ${
          isSold
            ? "border-muted-foreground/40 bg-muted/50 text-muted-foreground hover:bg-muted hover:border-muted-foreground/60"
            : "border-secondary bg-secondary/10 text-secondary hover:bg-secondary/20 hover:text-secondary"
        }`}
        onClick={handleToggleSold}
        disabled={soldPending}
      >
        <span className="text-sm font-black leading-tight">
          {isSold ? t("markAsAvailable") : t("markAsSold")}
        </span>
      </Button>
      <Button
        className="flex-1 h-14 rounded-2xl bg-red-500 hover:bg-red-600 text-white font-black text-sm shadow-[0_8px_20px_rgba(239,68,68,0.25)] transition-colors"
        onClick={handleDelete}
      >
        {t("deleteListing")}
      </Button>
    </div>
    </div>
  ) : isSold ? (
    user && listing.seller_id !== user.id ? (
      <motion.button
        whileTap={{ scale: 0.97 }}
        onClick={() => setRateSellerOpen(true)}
        className="w-full h-14 rounded-2xl bg-gradient-to-r from-amber-400 to-orange-400 text-white font-black text-base flex items-center justify-center gap-2 shadow-md hover:opacity-90 transition-opacity"
      >
        <Star className="h-5 w-5 fill-white" />
        {t("id_rate_seller")}
      </motion.button>
    ) : (
      <div className="w-full h-14 rounded-2xl bg-muted/60 border-2 border-muted flex items-center justify-center gap-2">
        <Tag className="h-5 w-5 text-muted-foreground/60" />
        <span className="font-black text-sm text-muted-foreground">{t("itemSoldNote")}</span>
      </div>
    )
  ) : (
    <div className="flex gap-3">
      {listing.is_for_rent && listing.rent_price && (
        <Button
          className="flex-1 h-14 rounded-2xl bg-secondary/10 border-2 border-secondary text-secondary hover:bg-secondary/20 hover:text-secondary"
          variant="outline"
          onClick={openChat}
        >
          <div className="flex flex-col items-center">
            <span className="text-[11px] font-bold opacity-80 uppercase tracking-wide">{t("rentDay")}</span>
            <span className="font-black text-base"><Price value={listing.rent_price} /><span className="text-xs font-bold opacity-70">{t("perDay")}</span></span>
          </div>
        </Button>
      )}
      {listing.is_for_sale && listing.price && (
        <Button
          className="flex-[2] h-14 rounded-2xl bg-gradient-to-r from-cta-from to-cta-to text-white font-black text-lg shadow-[0_8px_20px_rgba(139,92,246,0.3)] hover:opacity-90 transition-opacity"
          onClick={openChat}
        >
          <MessageCircle className="h-5 w-5 mr-1.5" />
          {t("messageSeller")}
        </Button>
      )}
      {!listing.is_for_sale && listing.is_for_rent && !listing.rent_price && (
        <Button
          className="flex-1 h-14 rounded-2xl bg-gradient-to-r from-cta-from to-cta-to text-white font-black text-lg shadow-[0_8px_20px_rgba(139,92,246,0.3)] hover:opacity-90 transition-opacity"
          onClick={openChat}
        >
          <MessageCircle className="h-5 w-5 mr-1.5" />
          {t("messageSeller")}
        </Button>
      )}
    </div>
  );

  return (
    <div className="min-h-full bg-background pb-10 sm:pb-16">

      {/* Top toolbar — in normal flow (not overlaid on the image), so the
          gallery below never has to fight for contrast against controls. */}
      <div className="flex items-center justify-between px-4 py-3 sm:px-6 lg:px-8 lg:py-4">
        <button
          onClick={() => window.history.back()}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-card card-shadow text-foreground hover:scale-105 transition-transform"
        >
          <ChevronLeft className="h-6 w-6" />
        </button>

        <div className="flex items-center gap-2">
          <LanguageSwitcher />
          <button onClick={handleShare} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-card card-shadow text-foreground hover:scale-105 transition-transform">
            <Share2 className="h-5 w-5" />
          </button>
          <button
            onClick={handleLikeToggle}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-card card-shadow text-muted-foreground hover:scale-105 transition-transform"
          >
            <Heart className={`h-6 w-6 transition-colors ${isLiked ? "fill-secondary text-secondary" : ""}`} />
          </button>
        </div>
      </div>

      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">

        {/* ── Two-column hero: gallery (left, ~58%) + sticky info panel (right) ── */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] lg:gap-10 xl:gap-14">

          {/* LEFT — image gallery */}
          <div>
            <ImageGallery images={images} title={listing.title} isSold={isSold} />
          </div>

          {/* RIGHT — sticky listing info panel */}
          <div className="mt-5 lg:mt-0">
            <div className="lg:sticky lg:top-6 rounded-3xl bg-card/70 backdrop-blur-md border border-border/40 card-shadow p-5 sm:p-6 space-y-5">

              {/* Badges */}
              <div className="flex items-center gap-2 flex-wrap">
                {listing.is_for_sale && (
                  <Badge className="bg-primary text-primary-foreground border-none font-black px-3 py-1 rounded-full text-xs uppercase tracking-wide">
                    {t("saleBadge")}
                  </Badge>
                )}
                {listing.is_for_rent && (
                  <Badge className="bg-secondary text-secondary-foreground border-none font-black px-3 py-1 rounded-full text-xs uppercase tracking-wide">
                    {t("rentBadge")}
                  </Badge>
                )}
                {isSold && (
                  <Badge className="bg-amber-100 text-amber-700 border border-amber-200 uppercase tracking-wider font-black px-3 py-1 rounded-full text-xs flex items-center gap-1">
                    <Tag className="h-3 w-3" />{t("soldLabel")}
                  </Badge>
                )}
                {listing.condition && (
                  <Badge variant="outline" className="border-border text-muted-foreground font-bold px-3 py-1 rounded-full text-xs">
                    {labelFor(t, CONDITION_KEYS, listing.condition)}
                  </Badge>
                )}
              </div>

              {/* Title */}
              <h1 className="text-2xl sm:text-3xl font-black leading-tight text-foreground">{listing.title}</h1>

              {/* Meta row */}
              <div className="flex items-center gap-4 text-xs text-muted-foreground font-bold flex-wrap -mt-1">
                {(listing.location || listing.seller_location) && (
                  <span className="flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-primary" />
                    {listing.location || listing.seller_location}
                  </span>
                )}
                <span className="flex items-center gap-1.5">
                  <Eye className="h-3.5 w-3.5 text-secondary" />
                  {listing.views || 0} {t("viewedLabel")}
                </span>
                {listing.sold_at && (
                  <span className="flex items-center gap-1.5 text-amber-600">
                    <Calendar className="h-3.5 w-3.5" />
                    {t("id_sold_on", { date: new Date(listing.sold_at).toLocaleDateString(i18n.language === "en" ? "en-GB" : "ka-GE", { day: "numeric", month: "short", year: "numeric" }) })}
                  </span>
                )}
              </div>

              {/* Seller profile preview + trust indicators */}
              <Link
                href={`/u/${encodeURIComponent(listing.seller_username || "")}`}
                className="flex items-center gap-3 p-3 rounded-2xl bg-muted/40 border border-border/30 hover:bg-muted/70 transition-colors"
                data-testid="seller-link"
              >
                <Avatar className="h-11 w-11 border-2 border-primary/20 shrink-0">
                  <AvatarImage src={listing.seller_avatar} />
                  <AvatarFallback className="bg-primary/10 text-primary font-black">{sellerInitial}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="font-extrabold text-foreground text-sm leading-tight flex items-center gap-1.5 truncate">
                    {listing.seller_username}
                    {listing.seller_is_verified && <VerifiedBadge size={14} />}
                    <AccountTypeBadge type={listing.seller_account_type} />
                  </p>
                  <div className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground mt-0.5">
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                    <span className="text-foreground">{listing.seller_rating ? Number(listing.seller_rating).toFixed(1) : t("newSeller")}</span>
                    {listing.seller_review_count > 0 && <span>({t("pr_reviews_count", { count: listing.seller_review_count })})</span>}
                  </div>
                  <MemberSince createdAt={listing.seller_created_at} sales={listing.seller_sales} className="mt-0.5" />
                </div>
                <ChevronRight className="h-5 w-5 text-muted-foreground shrink-0" />
              </Link>

              {/* Price */}
              <div className="flex items-center gap-3 flex-wrap">
                {listing.is_for_sale && listing.price && (
                  <div className="flex flex-col">
                    <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wide">{t("priceLabel")}</span>
                    <span className="text-3xl font-black text-primary"><Price value={listing.price} /></span>
                  </div>
                )}
                {listing.is_for_rent && listing.rent_price && (
                  <div className={`flex flex-col ${listing.is_for_sale ? "ml-2 pl-4 border-l border-border" : ""}`}>
                    <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wide">{t("rentDay")}</span>
                    <span className="text-2xl font-black text-secondary"><Price value={listing.rent_price} /></span>
                  </div>
                )}
              </div>

              {/* Main CTA */}
              {ctaBlock}

              {/* Hand-to-hand + safety reminder, compact */}
              <div className="space-y-2">
                <div className="flex items-start gap-2.5 bg-amber-50 border border-amber-200/60 rounded-2xl px-3.5 py-2.5">
                  <MapPin className="h-3.5 w-3.5 text-amber-600 mt-0.5 shrink-0" />
                  <p className="text-[12px] font-semibold text-amber-800 leading-snug">
                    {t("handoffBanner")}
                  </p>
                </div>
                <div className="flex items-center gap-2 px-1">
                  <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                    <ShieldCheck className="h-3.5 w-3.5 text-primary shrink-0" />{t("safetyMeetReminder")}
                  </span>
                  <Link href="/terms">
                    <span className="text-[11px] font-bold text-primary hover:underline cursor-pointer">
                      {t("readSafetyGuide")} →
                    </span>
                  </Link>
                </div>
              </div>

              {/* Short summary */}
              {description && (
                <p className="text-sm text-muted-foreground leading-relaxed line-clamp-3">
                  {description}
                </p>
              )}

              {/* Key details chips */}
              {(listing.size || listing.category || listing.fandom) && (
                <div>
                  <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest mb-2">{t("keyDetails")}</p>
                  <div className="grid grid-cols-2 gap-2.5">
                    {listing.size && (
                      <div className="bg-muted/50 px-3.5 py-2.5 rounded-xl">
                        <p className="text-[11px] text-muted-foreground font-bold mb-0.5">{t("size")}</p>
                        <p className="font-extrabold text-sm text-foreground">{listing.size}</p>
                      </div>
                    )}
                    {listing.category && (
                      <div className="bg-muted/50 px-3.5 py-2.5 rounded-xl">
                        <p className="text-[11px] text-muted-foreground font-bold mb-0.5">{t("category")}</p>
                        <p className="font-extrabold text-sm text-foreground capitalize">{categoryName}</p>
                      </div>
                    )}
                    {listing.fandom && (
                      <div className="bg-muted/50 px-3.5 py-2.5 rounded-xl col-span-2">
                        <p className="text-[11px] text-muted-foreground font-bold mb-0.5">{t("fandomLabel")}</p>
                        <p className="font-extrabold text-sm text-foreground">{listing.fandom}</p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ── Below-the-fold sections (item/ListingDetails.jsx) ── */}
        <ListingDetails listing={listing} isOwner={isOwner} onMessageSeller={openChat} />
      </div>

      {/* ── Quick chat with the seller (item/QuickChat.jsx) ── */}
      <QuickChat listing={listing} open={chatOpen} onClose={() => setChatOpen(false)} />

      {/* ── Rate Seller Overlay ────────────────────────────────────────── */}
      <AnimatePresence>
        {rateSellerOpen && listing && (
          <SellerReviewModal
            listing={listing}
            onClose={() => setRateSellerOpen(false)}
            onSubmitted={() => setTimeout(() => setRateSellerOpen(false), 2500)}
          />
        )}
      </AnimatePresence>

      {/* ── Delete Listing Confirmation ──────────────────────────────────── */}
      <ConfirmModal
        open={deleteConfirmOpen}
        variant="destructive"
        title={t("deleteListingTitle", "Delete Listing?")}
        description={t("deleteListingDescription", "Are you sure you want to delete this listing? This action cannot be undone.")}
        confirmLabel={t("deleteListing", "Delete Listing")}
        loading={isDeleting}
        onCancel={() => { if (!isDeleting) setDeleteConfirmOpen(false); }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
