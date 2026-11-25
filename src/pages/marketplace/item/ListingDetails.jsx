// Item page: ONE "Details" card under the photo and price — the description,
// then only the details the seller filled in (handover, category, fandom,
// size…), and the rental rules for rentals. The seller is shown once, at the
// top of the page (tap → their page), so there is no second seller card here.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Sparkles } from "lucide-react";
import Price from "@/components/Price";
import { InfoSection, INCLUDED_ITEM_KEYS, labelFor, DetailRow } from "@/pages/marketplace/item/detailParts";

// A longer free text (care instructions, damage policy) under a small label.
function TextBlock({ label, text }) {
  if (!text) return null;
  return (
    <div className="pt-3">
      <p className="text-xs font-bold text-muted-foreground mb-1">{label}</p>
      <p className="text-sm font-medium text-foreground leading-relaxed whitespace-pre-wrap break-words">{text}</p>
    </div>
  );
}

export function ListingDetails({ listing }) {
  const { t } = useTranslation();
  const [descExpanded, setDescExpanded] = useState(false);

  const description = listing.description || "";
  const descIsLong = description.length > 220;
  const rentalDurationText = listing.rental_duration === "custom"
    ? listing.rental_duration_custom
    : listing.rental_duration ? t(`rentalDuration_${listing.rental_duration}`) : null;
  // Categories are stored as codes ("outfit", "wig", …) with names cat_<code>.
  const categoryName = listing.category ? t(`cat_${listing.category}`, { defaultValue: listing.category }) : null;
  const included = Array.isArray(listing.included_items) && listing.included_items.length > 0
    ? listing.included_items.map((item) => labelFor(t, INCLUDED_ITEM_KEYS, item)).join(", ")
    : null;
  // Listings from before the handover option existed were pickup only.
  const deliveryMethod = listing.delivery_method || "pickup";
  const isRental = !!listing.is_for_rent;

  return (
    <div className="mt-6 lg:mt-10 lg:max-w-2xl" data-testid="listing-details">
      <InfoSection icon={Sparkles} title={t("id_details")} hasContent>
        {description && (
          <div className="mb-3">
            <p className="text-sm text-foreground/90 leading-relaxed font-medium whitespace-pre-wrap break-words">
              {descIsLong && !descExpanded ? `${description.slice(0, 220).trim()}…` : description}
            </p>
            {descIsLong && (
              <button onClick={() => setDescExpanded((v) => !v)} className="mt-1 text-xs font-bold text-primary hover:underline">
                {descExpanded ? t("viewLessDescription") : t("viewFullDescription")}
              </button>
            )}
          </div>
        )}
        <div className="space-y-0.5">
          <DetailRow label={t("deliveryMethodLabel")} value={t(`delivery_${deliveryMethod}`)} />
          <DetailRow label={t("categoryLabel")} value={categoryName} />
          <DetailRow label={t("fandomLabel")} value={listing.fandom} />
          <DetailRow label={t("brandLabel")} value={listing.brand && t(`brand_${listing.brand}`, { defaultValue: listing.brand })} />
          <DetailRow label={t("size")} value={listing.size} />
          <DetailRow label={t("heightRangeLabel")} value={listing.height_range} />
          <DetailRow label={t("measurementsLabel")} value={listing.measurements} />
          <DetailRow label={t("shoeSizeLabel")} value={listing.shoe_size} />
          <DetailRow label={t("includedItemsSection")} value={included} />
          {isRental && (
            <>
              <DetailRow label={t("depositLabel")} value={listing.deposit_amount != null ? <Price value={listing.deposit_amount} /> : null} />
              <DetailRow label={t("rentalDurationLabel")} value={rentalDurationText} />
            </>
          )}
        </div>
        {isRental && (
          <>
            <TextBlock label={t("careInstructionsLabel")} text={listing.care_instructions} />
            <TextBlock label={t("damagePolicyLabel")} text={listing.damage_policy} />
          </>
        )}
      </InfoSection>
    </div>
  );
}
