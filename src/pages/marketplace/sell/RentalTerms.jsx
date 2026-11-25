// Sell form, step 3 — the rental terms (shown when "for rent" is on).
// Always visible: the two required ones (deposit, how long). Everything else
// (size, what's included, condition, care and damage rules) is optional and
// sits behind "More details", opened automatically when something is filled.
import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { CheckCircle2, AlertTriangle, ChevronDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { LariAdornment } from "@/components/Price";

export function RentalTerms({ form }) {
  const {
    t, isForRent, depositAmount, setDepositAmount, rentalDuration, setRentalDuration,
    rentalDurationCustom, setRentalDurationCustom, sizeOption, setSizeOption, sizeCustom,
    setSizeCustom, heightRange, setHeightRange, measurements, setMeasurements, shoeSize,
    setShoeSize, includedItems, condition, setCondition, careInstructions, setCareInstructions,
    damagePolicy, setDamagePolicy, rentalErrors, setRentalErrors, depositRef, durationRef,
    RENTAL_DURATION_OPTIONS, SIZE_OPTIONS, INCLUDED_ITEM_OPTIONS, CONDITION_OPTIONS,
    toggleIncludedItem,
  } = form;
  const filledExtras = !!(sizeOption || sizeCustom || heightRange || measurements || shoeSize ||
    includedItems?.length || condition || careInstructions || damagePolicy);
  const [moreOpen, setMoreOpen] = useState(false);
  const showMore = moreOpen || filledExtras;
  return (
    <AnimatePresence>
      {isForRent && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="overflow-hidden"
        >
          <div className="flex flex-col gap-4">

            {/* Security deposit */}
            <div
              ref={depositRef}
              tabIndex={-1}
              className={`bg-card rounded-3xl card-shadow p-5 flex flex-col gap-2 outline-none ${
                rentalErrors.deposit ? "card-error" : ""
              }`}
            >
              <label className="text-sm font-bold text-foreground">
                {t("sl_deposit_title")} <span className="text-error">*</span>
              </label>
              <p className="text-xs text-muted-foreground font-medium -mt-1">
                {t("sl_deposit_hint")}
              </p>
              <div className="relative mt-1">
                <LariAdornment className="text-secondary" />
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={depositAmount}
                  onChange={e => { setDepositAmount(e.target.value); if (rentalErrors.deposit) setRentalErrors(p => ({ ...p, deposit: "" })); }}
                  placeholder={t("sl_ph_deposit")}
                  aria-invalid={!!rentalErrors.deposit}
                  className="w-full h-14 rounded-2xl bg-muted border-none pl-4 pr-14 text-2xl font-black text-foreground outline-none focus:ring-2 focus:ring-secondary/25 transition-shadow"
                />
              </div>
              {rentalErrors.deposit && (
                <p className="text-xs text-error font-semibold mt-1 flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  {rentalErrors.deposit}
                </p>
              )}
            </div>

            {/* Rental duration */}
            <div
              ref={durationRef}
              tabIndex={-1}
              className={`bg-card rounded-3xl card-shadow p-5 flex flex-col gap-3 outline-none ${
                rentalErrors.duration ? "card-error" : ""
              }`}
            >
              <label className="text-sm font-bold text-foreground">
                {t("rentalDurationLabel")} <span className="text-error">*</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                {RENTAL_DURATION_OPTIONS.map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => { setRentalDuration(opt.id); if (rentalErrors.duration) setRentalErrors(p => ({ ...p, duration: "" })); }}
                    className={`h-11 rounded-xl text-sm font-bold border-2 transition-colors ${
                      rentalDuration === opt.id
                        ? "bg-secondary/10 border-secondary text-secondary"
                        : "bg-muted border-transparent text-foreground hover:border-border"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {rentalDuration === "custom" && (
                <Input
                  value={rentalDurationCustom}
                  onChange={e => { setRentalDurationCustom(e.target.value); if (rentalErrors.duration) setRentalErrors(p => ({ ...p, duration: "" })); }}
                  placeholder={t("sl_ph_duration")}
                  className="bg-muted border-none h-12 rounded-xl text-sm font-medium focus-visible:ring-secondary/30"
                />
              )}
              {rentalErrors.duration && (
                <p className="text-xs text-error font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  {rentalErrors.duration}
                </p>
              )}
            </div>

            {/* Optional extras, folded */}
            {!showMore && (
              <button
                type="button"
                onClick={() => setMoreOpen(true)}
                className="flex items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-secondary/30 py-3 text-sm font-bold text-secondary hover:bg-secondary/5"
                data-testid="rental-more"
              >
                {t("sl_more_details")}
                <ChevronDown className="h-4 w-4" />
              </button>
            )}
            {showMore && (<>
            {/* Size information */}
            <div className="bg-card rounded-3xl card-shadow p-5 flex flex-col gap-4">
              <p className="text-sm font-bold text-foreground">{t("sl_size_info")}</p>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-muted-foreground uppercase tracking-wide">{t("sl_size")}</label>
                <div className="flex flex-wrap gap-2">
                  {SIZE_OPTIONS.map(opt => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setSizeOption(opt)}
                      className={`h-10 px-4 rounded-xl text-sm font-bold border-2 transition-colors ${
                        sizeOption === opt
                          ? "bg-secondary/10 border-secondary text-secondary"
                          : "bg-muted border-transparent text-foreground hover:border-border"
                      }`}
                    >
                      {opt === "custom" ? t("sl_custom") : opt}
                    </button>
                  ))}
                </div>
                {sizeOption === "custom" && (
                  <Input
                    value={sizeCustom}
                    onChange={e => setSizeCustom(e.target.value)}
                    placeholder={t("sl_ph_size")}
                    className="bg-muted border-none h-12 rounded-xl text-sm font-medium focus-visible:ring-secondary/30 mt-1"
                  />
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-muted-foreground uppercase tracking-wide">{t("sl_height")}</label>
                <Input
                  value={heightRange}
                  onChange={e => setHeightRange(e.target.value)}
                  placeholder={t("sl_ph_height")}
                  className="bg-muted border-none h-12 rounded-xl text-sm font-medium focus-visible:ring-secondary/30"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-muted-foreground uppercase tracking-wide">
                  {t("measurementsLabel")} <span className="text-muted-foreground/70 font-normal normal-case">({t("sl_optional")})</span>
                </label>
                <Input
                  value={measurements}
                  onChange={e => setMeasurements(e.target.value)}
                  placeholder={t("sl_ph_measure")}
                  className="bg-muted border-none h-12 rounded-xl text-sm font-medium focus-visible:ring-secondary/30"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-muted-foreground uppercase tracking-wide">
                  {t("shoeSizeLabel")} <span className="text-muted-foreground/70 font-normal normal-case">({t("sl_optional")})</span>
                </label>
                <Input
                  value={shoeSize}
                  onChange={e => setShoeSize(e.target.value)}
                  placeholder={t("sl_ph_shoe")}
                  className="bg-muted border-none h-12 rounded-xl text-sm font-medium focus-visible:ring-secondary/30"
                />
              </div>
            </div>

            {/* Included items */}
            <div className="bg-card rounded-3xl card-shadow p-5 flex flex-col gap-3">
              <p className="text-sm font-bold text-foreground">{t("sl_included")}</p>
              <div className="grid grid-cols-2 gap-2">
                {INCLUDED_ITEM_OPTIONS.map(opt => {
                  const checked = includedItems.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleIncludedItem(opt.id)}
                      className={`h-11 rounded-xl text-sm font-bold border-2 flex items-center justify-center gap-2 transition-colors ${
                        checked
                          ? "bg-secondary/10 border-secondary text-secondary"
                          : "bg-muted border-transparent text-foreground hover:border-border"
                      }`}
                    >
                      <span className={`h-4 w-4 rounded-md border-2 flex items-center justify-center shrink-0 ${checked ? "bg-secondary border-secondary" : "border-muted-foreground/30"}`}>
                        {checked && <CheckCircle2 className="h-3 w-3 text-white" />}
                      </span>
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Condition */}
            <div className="bg-card rounded-3xl card-shadow p-5 flex flex-col gap-2">
              <label className="text-sm font-bold text-foreground">{t("sl_condition")}</label>
              <select
                value={condition}
                onChange={e => setCondition(e.target.value)}
                className="bg-muted border-none h-12 rounded-xl text-sm font-medium px-3.5 outline-none focus:ring-2 focus:ring-secondary/25 text-foreground"
              >
                <option value="">{t("sl_select_condition")}</option>
                {CONDITION_OPTIONS.map(opt => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            </div>

            {/* Care / return instructions */}
            <div className="bg-card rounded-3xl card-shadow p-5 flex flex-col gap-1.5">
              <label className="text-sm font-bold text-foreground">
                {t("sl_care_label")}
                <span className="text-muted-foreground font-normal ml-2 text-xs">{t("sl_optional")}</span>
              </label>
              <textarea
                value={careInstructions}
                onChange={e => setCareInstructions(e.target.value)}
                placeholder={t("sl_ph_care")}
                rows={3}
                className="w-full rounded-xl bg-muted border-none p-3.5 text-sm font-medium resize-none outline-none focus:ring-2 focus:ring-secondary/25 placeholder:text-muted-foreground/50 leading-relaxed"
              />
            </div>

            {/* Damage policy */}
            <div className="bg-card rounded-3xl card-shadow p-5 flex flex-col gap-1.5">
              <label className="text-sm font-bold text-foreground">
                {t("damagePolicyLabel")}
                <span className="text-muted-foreground font-normal ml-2 text-xs">{t("sl_optional")}</span>
              </label>
              <textarea
                value={damagePolicy}
                onChange={e => setDamagePolicy(e.target.value)}
                placeholder={t("sl_ph_damage")}
                rows={3}
                className="w-full rounded-xl bg-muted border-none p-3.5 text-sm font-medium resize-none outline-none focus:ring-2 focus:ring-secondary/25 placeholder:text-muted-foreground/50 leading-relaxed"
              />
            </div>
            </>)}

          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
