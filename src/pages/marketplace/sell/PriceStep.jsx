// Sell form — Step 3 of 3: price, rental terms, handover and publish.
import { motion, AnimatePresence } from "framer-motion";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LariAdornment } from "@/components/Price";
import { RentalTerms } from "./RentalTerms";

export function PriceStep({ form }) {
  const {
    t, editId, city, isForSale, setIsForSale, isForRent, setIsForRent, salePrice, setSalePrice,
    rentPrice, setRentPrice, deliveryMethod, setDeliveryMethod, deliveryError, setDeliveryError,
    deliveryRef, DELIVERY_OPTIONS, submitting, priceErrors, setPriceErrors,
    listingTypeError, setListingTypeError, salePriceRef, rentPriceRef, listingTypeRef,
    onPublish,
  } = form;
  return (
    <>
      <h2 className="type-title text-foreground">{t("setYourPrice")}</h2>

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
            role="switch"
            aria-checked={isForSale}
            aria-label={t("forSale")}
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
                  step="0.01"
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
            role="switch"
            aria-checked={isForRent}
            aria-label={t("forRent")}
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
                <LariAdornment className="text-secondary" suffix={t("perDay")} />
                <input
                  ref={rentPriceRef}
                  type="number"
                  min="0"
                  step="0.01"
                  value={rentPrice}
                  onChange={e => { setRentPrice(e.target.value); if (priceErrors.rent) setPriceErrors(p => ({ ...p, rent: "" })); }}
                  placeholder="0"
                  aria-invalid={!!priceErrors.rent}
                  className="w-full h-14 rounded-2xl bg-muted border-none pl-4 pr-28 text-2xl font-black text-foreground outline-none focus:ring-2 focus:ring-secondary/25 transition-shadow"
                />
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

      {/* Publish */}
      <motion.div>
        <Button
          type="button"
          onClick={onPublish}
          disabled={submitting}
          className="w-full h-14 rounded-2xl btn-signature font-extrabold text-base hover:opacity-90 transition-opacity disabled:opacity-60"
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
