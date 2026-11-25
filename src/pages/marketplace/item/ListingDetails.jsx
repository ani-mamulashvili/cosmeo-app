// Item page: the detail sections below the photo and price — description,
// costume details, included items, size, condition, rental rules, handover
// and the seller card.
import { useState } from "react";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { Star, MessageCircle, Calendar, Tag, Ruler, Truck, ListChecks, Sparkles, ChevronRight, ShieldCheck } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import VerifiedBadge from "@/components/VerifiedBadge";
import AccountTypeBadge from "@/components/AccountTypeBadge";
import MemberSince from "@/components/MemberSince";
import Price from "@/components/Price";
import { InfoSection, CONDITION_KEYS, INCLUDED_ITEM_KEYS, labelFor, DetailRow } from "@/pages/marketplace/item/detailParts";

export function ListingDetails({ listing, isOwner, onMessageSeller }) {
  const { t } = useTranslation();
  const [descExpanded, setDescExpanded] = useState(false);

  const sellerInitial = listing.seller_username ? listing.seller_username.slice(0, 2).toUpperCase() : "U";
  const description = listing.description || "";
  const descIsLong = description.length > 220;
  const rentalDurationText = listing.rental_duration === "custom"
    ? listing.rental_duration_custom
    : listing.rental_duration ? t(`rentalDuration_${listing.rental_duration}`) : null;
  const hasCostumeDetails = !!(listing.fandom || listing.brand || listing.category);
  // Categories are stored as codes ("outfit", "wig", …) with names cat_<code>.
  const categoryName = listing.category ? t(`cat_${listing.category}`, { defaultValue: listing.category }) : null;
  const hasIncludedItems = Array.isArray(listing.included_items) && listing.included_items.length > 0;
  const hasSizeInfo = !!(listing.size || listing.height_range || listing.measurements || listing.shoe_size);
  const hasRentalRules = listing.is_for_rent && !!(listing.deposit_amount || rentalDurationText || listing.care_instructions || listing.damage_policy);
  // Listings from before the handover option existed were pickup only.
  const deliveryMethod = listing.delivery_method || "pickup";

  return (
    <div className="mt-8 lg:mt-12 grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">

      <InfoSection icon={Sparkles} title={t("descriptionSection")} hasContent={!!description}>
        <p className="text-sm text-muted-foreground leading-relaxed font-medium whitespace-pre-wrap">
          {descIsLong && !descExpanded ? `${description.slice(0, 220).trim()}…` : description}
        </p>
        {descIsLong && (
          <button
            onClick={() => setDescExpanded((v) => !v)}
            className="mt-2 text-xs font-bold text-primary hover:underline"
          >
            {descExpanded ? t("viewLessDescription") : t("viewFullDescription")}
          </button>
        )}
      </InfoSection>

      <InfoSection icon={Tag} title={t("costumeDetailsSection")} hasContent={hasCostumeDetails}>
        <div className="space-y-0.5">
          <DetailRow label={t("fandomLabel")} value={listing.fandom} />
          <DetailRow label={t("brandLabel")} value={listing.brand && t(`brand_${listing.brand}`, { defaultValue: listing.brand })} />
          <DetailRow label={t("categoryLabel")} value={categoryName} />
        </div>
      </InfoSection>

      <InfoSection icon={ListChecks} title={t("includedItemsSection")} hasContent={hasIncludedItems}>
        <ul className="space-y-1.5">
          {(listing.included_items || []).map((item, i) => (
            <li key={i} className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <span className="h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
              {labelFor(t, INCLUDED_ITEM_KEYS, item)}
            </li>
          ))}
        </ul>
      </InfoSection>

      <InfoSection icon={Ruler} title={t("sizeInformationSection")} hasContent={hasSizeInfo}>
        <div className="space-y-0.5">
          <DetailRow label={t("size")} value={listing.size} />
          <DetailRow label={t("heightRangeLabel")} value={listing.height_range} />
          <DetailRow label={t("measurementsLabel")} value={listing.measurements} />
          <DetailRow label={t("shoeSizeLabel")} value={listing.shoe_size} />
        </div>
      </InfoSection>

      <InfoSection icon={ShieldCheck} title={t("conditionSection")} hasContent={!!listing.condition}>
        <p className="text-sm font-extrabold text-foreground">{labelFor(t, CONDITION_KEYS, listing.condition)}</p>
      </InfoSection>

      <InfoSection icon={Calendar} title={t("rentalRulesSection")} hasContent={hasRentalRules}>
        <div className="space-y-0.5">
          <DetailRow label={t("depositLabel")} value={listing.deposit_amount != null ? <Price value={listing.deposit_amount} /> : null} />
          <DetailRow label={t("rentalDurationLabel")} value={rentalDurationText} />
          <DetailRow label={t("careInstructionsLabel")} value={listing.care_instructions} />
          <DetailRow label={t("damagePolicyLabel")} value={listing.damage_policy} />
        </div>
      </InfoSection>

      <InfoSection icon={Truck} title={t("deliveryOptionsSection")} hasContent>
        <div className="space-y-0.5">
          <DetailRow label={t("deliveryMethodLabel")} value={t(`delivery_${deliveryMethod}`)} />
          <DetailRow label={t("locationLabel")} value={listing.location || listing.seller_location} />
        </div>
      </InfoSection>

      <InfoSection icon={Star} title={t("sellerInformationSection")} hasContent={true}>
        <div className="flex items-center gap-3 mb-3">
          <Avatar className="h-12 w-12 border-2 border-primary/20 shrink-0">
            <AvatarImage src={listing.seller_avatar} />
            <AvatarFallback className="bg-primary/10 text-primary font-black">{sellerInitial}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="font-extrabold text-foreground text-sm leading-tight flex items-center gap-1.5 truncate">
              {listing.seller_username}
              {listing.seller_is_verified && <VerifiedBadge size={14} />}
                <AccountTypeBadge type={listing.seller_account_type} />
            </p>
            <div className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground mt-0.5 flex-wrap">
              <span className="flex items-center gap-1">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                {listing.seller_rating ? Number(listing.seller_rating).toFixed(1) : t("newSeller")}
              </span>
            </div>
            <MemberSince createdAt={listing.seller_created_at} sales={listing.seller_sales} className="mt-0.5" />
          </div>
        </div>
        {listing.seller_bio && (
          <p className="text-sm text-muted-foreground leading-relaxed font-medium mb-3">{listing.seller_bio}</p>
        )}
        <Link
          href={`/u/${encodeURIComponent(listing.seller_username || "")}`}
          className="w-full h-11 mb-2 rounded-xl border border-border/60 hover:bg-muted/50 text-foreground font-bold text-sm flex items-center justify-center gap-1.5 transition-colors"
          data-testid="seller-page-link"
        >
          {t("sp_see_profile")}
          <ChevronRight className="h-4 w-4 text-muted-foreground" />
        </Link>
        {!isOwner && (
          <button
            onClick={onMessageSeller}
            className="w-full h-11 rounded-xl bg-muted/60 hover:bg-muted text-foreground font-bold text-sm flex items-center justify-center gap-2 transition-colors"
          >
            <MessageCircle className="h-4 w-4" />
            {t("messageSeller")}
            <ChevronRight className="h-4 w-4 opacity-50" />
          </button>
        )}
      </InfoSection>
    </div>
  );
}
