// Sell form — Step 2 of 3: title, description, fandom, brand, city.
import { useState } from "react";
import { Plus } from "lucide-react";
import CityPicker from "@/components/CityPicker";
import { Input } from "@/components/ui/input";
import { BRAND_OPTIONS } from "./sellOptions";

export function DetailsStep({ form }) {
  const {
    t, city, setCity, brand, setBrand, register, errors, activeCat,
  } = form;
  // Brand rarely matters for cosplay: behind a small link, open when already set.
  const [brandOpen, setBrandOpen] = useState(false);
  const showBrand = brandOpen || !!brand;
  return (
    <>
      <div>
        <h2 className="text-2xl font-black text-foreground mb-1">{t("tellBuyersMore")}</h2>
        <p className="text-sm text-muted-foreground font-medium">
          {activeCat && <>{t(activeCat.labelKey)} · </>}{t("goodTitles")}
        </p>
      </div>

      <div className="bg-card rounded-3xl card-shadow p-5 flex flex-col gap-5">
        {/* Title */}
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-bold text-foreground">{t("titleLabel")} <span className="text-error">*</span></label>
          <Input
            {...register("title")}
            aria-invalid={!!errors.title}
            placeholder={t("sl_ph_title")}
            className="bg-muted border-none h-12 rounded-xl text-sm font-medium focus-visible:ring-primary/30"
          />
          {errors.title && <p className="text-xs text-error font-medium">{errors.title.message}</p>}
        </div>

        {/* Description */}
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-bold text-foreground">{t("descriptionLabel")} <span className="text-error">*</span></label>
          <textarea
            {...register("description")}
            aria-invalid={!!errors.description}
            placeholder={t("sl_ph_desc")}
            rows={4}
            className="w-full rounded-xl bg-muted border-none p-3.5 text-sm font-medium resize-none outline-none focus:ring-2 focus:ring-primary/25 placeholder:text-muted-foreground/50 leading-relaxed transition-shadow"
          />
          {errors.description && <p className="text-xs text-error font-medium">{errors.description.message}</p>}
        </div>

        {/* Fandom */}
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-bold text-foreground">
            {t("fandomLabel")}
            <span className="text-muted-foreground font-normal ml-2 text-xs">{t("optional")}</span>
          </label>
          <Input
            {...register("fandom")}
            placeholder={t("sl_ph_fandom")}
            className="bg-muted border-none h-12 rounded-xl text-sm font-medium focus-visible:ring-primary/30"
          />
        </div>

        {/* Brand / Maker (optional, folded) */}
        {!showBrand && (
          <button type="button" onClick={() => setBrandOpen(true)}
            className="self-start flex items-center gap-1 text-xs font-bold text-primary hover:underline" data-testid="add-brand">
            <Plus className="h-3.5 w-3.5" />{t("brandLabel")}
          </button>
        )}
        {showBrand && (
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-bold text-foreground">
            {t("brandLabel")}
            <span className="text-muted-foreground font-normal ml-2 text-xs">{t("optional")}</span>
          </label>
          <select
            value={brand}
            onChange={e => setBrand(e.target.value)}
            className="bg-muted border-none h-12 rounded-xl text-sm font-medium px-3.5 outline-none focus:ring-2 focus:ring-primary/25 text-foreground"
          >
            <option value="">{t("brandPlaceholder")}</option>
            {BRAND_OPTIONS.map(b => (
              <option key={b.id} value={b.id}>{t(b.labelKey)}</option>
            ))}
          </select>
        </div>
        )}

        {/* Location */}
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-bold text-foreground">
            {t("locationLabel")}
            <span className="text-muted-foreground font-normal ml-2 text-xs">{t("locationHint")}</span>
          </label>
          <CityPicker value={city} onChange={setCity} />
        </div>
      </div>
    </>
  );
}
