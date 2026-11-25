// Sell form — Step 2 of 3: title, description, fandom, size, brand, event, city.
import CityPicker from "@/components/CityPicker";
import { useTranslation } from "react-i18next";
import { formatEventDates } from "@/lib/events";
import { Input } from "@/components/ui/input";
import { BRAND_OPTIONS } from "./sellOptions";

export function DetailsStep({ form }) {
  const {
    t, city, setCity, brand, setBrand, register, errors, activeCat,
    SIZE_OPTIONS, sizeOption, setSizeOption, sizeCustom, setSizeCustom,
    eventId, setEventId, eventOptions,
  } = form;
  const { i18n } = useTranslation();
  return (
    <>
      <div>
        <h2 className="type-title text-foreground mb-1">{t("tellBuyersMore")}</h2>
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
            className="w-full rounded-xl bg-muted border-none p-3.5 text-sm font-medium resize-none outline-none focus:ring-2 focus:ring-primary/25 placeholder:text-muted-foreground leading-relaxed transition-shadow"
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

        {/* Size (every listing — buyers can filter by it) */}
        <div className="flex flex-col gap-1.5" data-testid="size-picker">
          <label className="text-sm font-bold text-foreground">
            {t("sl_size")}
            <span className="text-muted-foreground font-normal ml-2 text-xs">{t("optional")}</span>
          </label>
          <div className="flex flex-wrap gap-2">
            {SIZE_OPTIONS.map(opt => (
              <button
                key={opt}
                type="button"
                onClick={() => setSizeOption(sizeOption === opt ? "" : opt)}
                aria-pressed={sizeOption === opt}
                className={`h-10 px-4 rounded-xl text-sm font-bold border-2 transition-colors ${
                  sizeOption === opt
                    ? "bg-primary/10 border-primary text-primary"
                    : "bg-muted border-transparent text-foreground hover:border-border"
                }`}
                data-testid={`size-${opt}`}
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
              className="bg-muted border-none h-12 rounded-xl text-sm font-medium focus-visible:ring-primary/30 mt-1"
            />
          )}
        </div>

        {/* Brand / Maker (buyers can filter by it) */}
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-bold text-foreground">
            {t("brandLabel")}
            <span className="text-muted-foreground font-normal ml-2 text-xs">{t("optional")}</span>
          </label>
          <select
            value={brand}
            onChange={e => setBrand(e.target.value)}
            className="bg-muted border-none h-12 rounded-xl text-sm font-medium px-3.5 outline-none focus:ring-2 focus:ring-primary/25 text-foreground"
            data-testid="brand-select"
          >
            <option value="">{t("brandPlaceholder")}</option>
            {BRAND_OPTIONS.map(b => (
              <option key={b.id} value={b.id}>{t(b.labelKey)}</option>
            ))}
          </select>
        </div>

        {/* For an event? (only when there are events to choose from) */}
        {eventOptions.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-bold text-foreground" htmlFor="sell-event">
              {t("sl_event")}
              <span className="text-muted-foreground font-normal ml-2 text-xs">{t("optional")}</span>
            </label>
            <select
              id="sell-event"
              value={eventId}
              onChange={e => setEventId(e.target.value)}
              className="bg-muted border-none h-12 rounded-xl text-sm font-medium px-3.5 outline-none focus:ring-2 focus:ring-primary/25 text-foreground"
              data-testid="event-select"
            >
              <option value="">{t("sl_event_none")}</option>
              {eventOptions.map(ev => (
                <option key={ev.id} value={String(ev.id)}>{ev.title} · {formatEventDates(ev.starts_on, ev.ends_on, i18n.language)}</option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">{t("sl_event_hint")}</p>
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
