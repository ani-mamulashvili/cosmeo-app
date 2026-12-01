import { Link, useLocation } from "wouter";
import { cityLabel } from "@/components/CityPicker";
import { Heart, Star, MapPin, Package, Truck, CalendarCheck } from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { useState, useEffect } from "react";
import { useToast } from "@/hooks/useToast";
import { useAuth } from "@/hooks/useAuth";
import { api } from "@/lib/api";
import { useTranslation } from "react-i18next";
import { getThumbUrl } from "@/lib/imageUtils";
import Price from "@/components/Price";
import { useTilt } from "@/hooks/useTilt";
import { EASE_SOFT } from "@/lib/motion";

// `note`: an optional line under the title (e.g. "available for 12 December"
// on an event page; shown for rentals only).
export default function ListingCard({ listing, index = 0, note = null }) {
  const { t } = useTranslation();
  const [isLiked, setIsLiked] = useState(listing.is_favorited || false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [pulse, setPulse] = useState(false);
  const tiltRef = useTilt();
  const { toast } = useToast();
  const { user } = useAuth();
  const [, setLocation] = useLocation();

  useEffect(() => {
    if (listing.is_favorited !== undefined) setIsLiked(listing.is_favorited);
  }, [listing.is_favorited]);

  const toggleLike = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!user) {
      toast({ title: t("signInToSave", "Sign in to save items"), description: t("signInToSaveDesc", "Create a free account to build your wishlist.") });
      setLocation("/login");
      return;
    }
    const next = !isLiked;
    setIsLiked(next);
    if (next) setPulse(true);
    try {
      if (next) {
        await api.favorites.add(listing.id);
        toast({ title: t("savedToWishlist", "Saved to Wishlist"), description: listing.title });
      } else {
        await api.favorites.remove(listing.id);
        toast({ title: t("removedFromWishlist", "Removed from Wishlist") });
      }
    } catch (err) {
      setIsLiked(!next);
      toast({ title: t("err_generic"), description: err.message, variant: "destructive" });
    }
  };

  // Use thumbnail (600 px WebP) for cards — full image is used in ItemDetail.
  const imageSrc = getThumbUrl(listing.images?.[0] ?? null);

  const city = listing.location || listing.seller_location || null;
  const rating = listing.seller_rating ? Number(listing.seller_rating).toFixed(1) : null;

  const isRent = listing.is_for_rent && listing.rent_price;
  const isSale = listing.is_for_sale && listing.price;
  const ships = listing.delivery_method === "shipping" || listing.delivery_method === "both";

  return (
    // Outer layer: arrives once (rising a few pixels, first cards first, capped
    // so long lists never wait). Inner layer: the card surface that tilts toward
    // the pointer and lifts (useTilt + .depth-card in src/styles/motion.css).
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, ease: EASE_SOFT, delay: Math.min(index, 8) * 0.03 }}
      className="relative flex flex-col"
      data-testid={`listing-card-${listing.id}`}
    >
     <div ref={tiltRef} className="depth-card group relative flex flex-1 flex-col overflow-hidden rounded-3xl bg-card cursor-pointer">
      <Link href={`/item/${listing.id}`}>
        <div className="block h-full w-full">

          {/* ── Image ──────────────────────────────────────────────── */}
          <div className="relative aspect-square w-full overflow-hidden bg-muted rounded-t-3xl">
            {imageSrc ? (
              <img
                src={imageSrc}
                alt={listing.title}
                className="depth-photo photo-settle h-full w-full object-cover object-[50%_30%]"
                data-loaded={imgLoaded ? "" : undefined}
                onLoad={() => setImgLoaded(true)}
                onError={(e) => {
                  setImgLoaded(true);
                  e.target.style.display = "none";
                  const placeholder = e.target.nextElementSibling;
                  if (placeholder) placeholder.style.display = "flex";
                }}
              />
            ) : null}
            <div
              className="h-full w-full bg-gradient-to-br from-lavender-soft to-info-soft items-center justify-center"
              style={{ display: imageSrc ? "none" : "flex" }}
            >
              <Package className="h-10 w-10 text-primary/20" />
            </div>
            {/* A faint light that follows the pointer (fine pointers only). */}
            <div className="depth-glare absolute inset-0" aria-hidden="true" />
            {/* Shimmer skeleton shown while the thumbnail URL is in flight */}
            {imageSrc && !imgLoaded && (
              <div className="absolute inset-0 animate-pulse bg-muted pointer-events-none" />
            )}

            {/* Heart */}
            <button
              data-testid={`btn-like-${listing.id}`}
              onClick={toggleLike}
              className="absolute right-2.5 top-2.5 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-card/90 backdrop-blur-sm shadow-md text-muted-foreground transition-transform duration-150 active:scale-[0.94]"
            >
              <Heart
                className={cn("h-4 w-4 transition-colors", isLiked ? "fill-blush text-blush-ink" : "", pulse && "heart-pulse")}
                onAnimationEnd={() => setPulse(false)}
              />
            </button>

            {/* Boosted (paid) listing — labelled, top left */}
            {listing.is_boosted && (
              <div className="absolute left-2.5 top-2.5">
                <span className="text-[10px] font-black bg-gold text-on-pastel px-2 py-0.5 rounded-full shadow" data-testid="chip-boosted">
                  {t("boosted_tag")}
                </span>
              </div>
            )}

            {/* Ships across Georgia — bottom left */}
            {ships && (
              <div className="absolute left-2.5 bottom-2.5">
                <span className="flex items-center gap-1 text-[10px] font-bold bg-card/90 text-foreground backdrop-blur-sm px-2 py-0.5 rounded-full shadow" data-testid="chip-ships">
                  <Truck className="h-3 w-3" />
                  {t("card_ships")}
                </span>
              </div>
            )}

            {/* Type chip — top left */}
            {isRent && !isSale && (
              <div className="absolute left-2.5 top-2.5">
                <span className="text-[10px] font-bold bg-info text-on-pastel px-2 py-0.5 rounded-full shadow">
                  {t("rentLabel", "Rent")}
                </span>
              </div>
            )}
          </div>

          {/* ── Card body ──────────────────────────────────────────── */}
          <div className="px-3 pt-2.5 pb-3">

            {/* Price row */}
            <div className="flex items-baseline gap-2 mb-0.5">
              {isSale && (
                <span className="text-base font-black text-foreground">
                  <Price value={listing.price} />
                </span>
              )}
              {isRent && (
                <span className={`text-sm font-bold ${isSale ? "text-muted-foreground" : "text-secondary font-black text-base"}`}>
                  <Price value={listing.rent_price} /><span className="text-xs font-semibold">{t("perDay")}</span>
                </span>
              )}
            </div>

            <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-foreground/90 mb-2">
              {listing.title}
            </h3>
            {note && isRent && (
              <p className="flex items-center gap-1 -mt-1 mb-2 text-[11px] font-bold text-info-ink" data-testid="card-note">
                <CalendarCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="line-clamp-1">{note}</span>
              </p>
            )}

            {/* Rating + City */}
            <div className="flex items-center justify-between gap-1">
              {rating ? (
                <div className="flex items-center gap-1 min-w-0">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400 shrink-0" />
                  <span className="text-xs font-bold text-foreground">{rating}</span>
                  {listing.seller_review_count > 0 && (
                    <span className="text-[10px] text-muted-foreground font-medium">({listing.seller_review_count})</span>
                  )}
                </div>
              ) : <div />}

              {city && (
                <div className="flex items-center gap-0.5 min-w-0 shrink-0">
                  <MapPin className="h-2.5 w-2.5 text-muted-foreground shrink-0" />
                  <span className="text-[10px] text-muted-foreground font-semibold truncate max-w-[64px]">{cityLabel(city, t)}</span>
                </div>
              )}
            </div>

          </div>
        </div>
      </Link>
     </div>
    </motion.div>
  );
}
