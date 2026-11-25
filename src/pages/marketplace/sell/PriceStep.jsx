// Sell form — Step 3 of 3: price, rental terms, handover, preview and publish.
import { motion, AnimatePresence } from "framer-motion";
import { MapPin, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import Price, { LariAdornment } from "@/components/Price";
import { PLACEHOLDER } from "./sellOptions";
import { RentalTerms } from "./RentalTerms";

export function PriceStep({ form }) {
  const {
    t, editId, category, city, isForSale, setIsForSale, isForRent, setIsForRent, salePrice, setSalePrice,
    rentPrice, setRentPrice, deliveryMethod, setDeliveryMethod, deliveryError, setDeliveryError,
    deliveryRef, DELIVERY_OPTIONS, uploadedImages, submitting, priceErrors, setPriceErrors,
    listingTypeError, setListingTypeError, salePriceRef, rentPriceRef, listingTypeRef, getValues,
    onPublish, activeCat,
  } = form;
  return (
    <>
      <div>
        <h2 className="text-2xl font-black text-foreground mb-1">{t("setYourPrice")}</h2>
        <p className="text-sm text-muted-foreground font-medium">{t("pricingBothOptions")}</p>
      </div>

      {/* Listing type selection error (Sell / Rent) */}
      {listingTypeError && (
        <div className="flex items-start gap-2 rounded-2xl border border-error/30 bg-error/5 p-3 text-error">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <p className="text-xs font-semibold leading-relaxed">{t("sl_need_type")}</p>
        </div>
      )}

      {/* For Sale */}
      <div
        ref={listingTypeRef}
        tabIndex={-1}
        className={`bg-card rounded-3xl card-shadow p-5 flex flex-col gap-4 transition-all outline-none ${
          isForSale ? "ring-2 ring-primary/30" : ""
        } ${listingTypeError ? "card-error" : ""}`}
      >
        <div className="flex items-center justify-between">
          <div>
            <p className="font-extrabold text-foreground">{t("forSale")}</p>
            <p className="text-xs text-muted-foreground font-medium mt-0.5">{t("oneTimePurchase")}</p>
          </div>
          <button
            type="button"
            onClick={() => { setIsForSale(v => !v); setListingTypeError(false); }}
            className={`w-12 h-6 rounded-full transition-colors relative ${isForSale ? "bg-primary" : "bg-muted"}`}
          >
            <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-all ${isForSale ? "left-7" : "left-1"}`} />
          </button>
        </div>
        <AnimatePresence>
          {isForSale && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18 }} className="overflow-hidden">
              <div className="relative">
                <LariAdornment className="text-primary" />
                <input
                  ref={salePriceRef}
                  type="number"
                  min="0"
                  step="1"
                  value={salePrice}
                  onChange={e => { setSalePrice(e.target.value); if (priceErrors.sale) setPriceErrors(p => ({ ...p, sale: "" })); }}
                  placeholder="0"
                  aria-invalid={!!priceErrors.sale}
                  className="w-full h-14 rounded-2xl bg-muted border-none pl-4 pr-14 text-2xl font-black text-foreground outline-none focus:ring-2 focus:ring-primary/25 transition-shadow"
                />
              </div>
              {priceErrors.sale && (
                <p className="text-xs text-error font-semibold mt-2 flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  {priceErrors.sale}
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* For Rent */}
      <div
        className={`bg-card rounded-3xl card-shadow p-5 flex flex-col gap-4 transition-all ${
          isForRent ? "ring-2 ring-secondary/30" : ""
        } ${listingTypeError ? "card-error" : ""}`}
      >
        <div className="flex items-center justify-between">
          <div>
            <p className="font-extrabold text-foreground">{t("forRent")}</p>
            <p className="text-xs text-muted-foreground font-medium mt-0.5">{t("dailyRentalRate")}</p>
          </div>
          <button
            type="button"
            onClick={() => { setIsForRent(v => !v); setListingTypeError(false); }}
            className={`w-12 h-6 rounded-full transition-colors relative ${isForRent ? "bg-secondary" : "bg-muted"}`}
          >
            <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-all ${isForRent ? "left-7" : "left-1"}`} />
          </button>
        </div>
        <AnimatePresence>
          {isForRent && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18 }} className="overflow-hidden">
              <div className="relative">
                <LariAdornment className="text-secondary" />
                <input
                  ref={rentPriceRef}
                  type="number"
                  min="0"
                  step="1"
                  value={rentPrice}
                  onChange={e => { setRentPrice(e.target.value); if (priceErrors.rent) setPriceErrors(p => ({ ...p, rent: "" })); }}
                  placeholder="0"
                  aria-invalid={!!priceErrors.rent}
                  className="w-full h-14 rounded-2xl bg-muted border-none pl-4 pr-14 text-2xl font-black text-foreground outline-none focus:ring-2 focus:ring-secondary/25 transition-shadow"
                />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm text-muted-foreground font-bold">{t("perDay")}</span>
              </div>
              {priceErrors.rent && (
                <p className="text-xs text-error font-semibold mt-2 flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  {priceErrors.rent}
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ══ Rental-specific details ══════════════════════════════
          Only rendered when isForRent — sale/commission listings
          never see or submit any of these fields. ══════════════ */}
      <RentalTerms form={form} />

      {/* How the buyer gets the item (every listing) */}
      <div
        ref={deliveryRef}
        tabIndex={-1}
        className={`bg-card rounded-3xl card-shadow p-5 flex flex-col gap-3 outline-none ${deliveryError ? "card-error" : ""}`}
        data-testid="handover-card"
      >
        <label className="text-sm font-bold text-foreground">
          {t("sl_handover_title")} <span className="text-error">*</span>
        </label>
        <div className="grid grid-cols-3 gap-2">
          {DELIVERY_OPTIONS.map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => { setDeliveryMethod(opt.id); setDeliveryError(false); }}
              className={`min-h-11 rounded-xl text-xs font-bold border-2 px-1 py-2 leading-tight transition-colors ${
                deliveryMethod === opt.id
                  ? "bg-secondary/10 border-secondary text-secondary"
                  : "bg-muted border-transparent text-foreground hover:border-border"
              }`}
              data-testid={`handover-${opt.id}`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {deliveryError && (
          <p className="text-xs text-error font-semibold flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            {t("sl_err_handover")}
          </p>
        )}
        <p className="text-xs text-muted-foreground font-medium leading-relaxed">
          {deliveryMethod === "pickup" ? t("sl_handover_meet_hint", { city: city || t("sl_handover_no_city") })
            : deliveryMethod ? t("sl_handover_ship_hint")
            : t("sl_handover_hint")}
        </p>
      </div>

      {/* Preview card */}
      {(getValues("title") || category) && (
        <div className="bg-card rounded-3xl card-shadow p-4">
          <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">{t("preview")}</p>
          <div className="flex items-center gap-3">
            <div className="h-14 w-14 rounded-2xl overflow-hidden bg-muted shrink-0">
              <img
                key={uploadedImages[0]?.id ?? "placeholder"}
                src={uploadedImages[0]?.url || uploadedImages[0]?.previewUrl || PLACEHOLDER[category]}
                alt=""
                className="h-full w-full object-cover"
                onError={(e) => {
                  // Mirror the step-0 thumbnail's resilience: if the
                  // server URL fails, fall back to the still-alive
                  // local blob preview instead of showing nothing.
                  const fallback = uploadedImages[0]?.previewUrl;
                  if (fallback && e.target.src !== fallback) {
                    console.warn("[sell] preview server URL failed, falling back to blob preview:", e.target.src);
                    e.target.src = fallback;
                  } else {
                    console.error("[sell] preview image failed to load:", e.target.src);
                  }
                }}
              />
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-bold text-foreground text-sm line-clamp-1">{getValues("title") || t("yourListingTitle")}</p>
              <p className="text-xs text-muted-foreground font-medium mt-0.5 flex items-center gap-1 flex-wrap">
                {activeCat && t(activeCat.labelKey)}
                {city && <><MapPin className="h-3 w-3 inline" />{city}</>}
              </p>
              <div className="flex gap-2 mt-1.5">
                {isForSale && salePrice && <span className="text-xs font-bold bg-primary/10 text-primary px-2 py-0.5 rounded-full"><Price value={salePrice} /></span>}
                {isForRent && rentPrice && <span className="text-xs font-bold bg-secondary/10 text-secondary px-2 py-0.5 rounded-full"><Price value={rentPrice} />{t("perDay")}</span>}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Publish */}
      <motion.div whileTap={{ scale: 0.97 }}>
        <Button
          type="button"
          onClick={onPublish}
          disabled={submitting}
          className="w-full h-14 rounded-2xl bg-gradient-to-r from-cta-from to-cta-to text-white font-extrabold text-base shadow-[0_4px_20px_rgba(124,58,237,0.3)] hover:opacity-90 transition-opacity disabled:opacity-60"
        >
          {submitting ? (
            <span className="h-5 w-5 rounded-full border-2 border-white/40 border-t-white animate-spin" />
          ) : (
            editId ? t("sl_save_changes") : t("publishListing")
          )}
        </Button>
      </motion.div>
    </>
  );
}
