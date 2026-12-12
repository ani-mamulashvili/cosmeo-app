import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

// Known cities, stored by their English name ("Tbilisi") and shown translated.
// Older listings and profiles may hold any of these, so all stay translatable,
// but only the two cities where the cosplay community actually is are offered
// as quick choices; everyone else types their own.
export const CITIES = [
  { key: "city_tbilisi", en: "Tbilisi" },
  { key: "city_batumi",  en: "Batumi" },
  { key: "city_kutaisi", en: "Kutaisi" },
  { key: "city_rustavi", en: "Rustavi" },
  { key: "city_zugdidi", en: "Zugdidi" },
  { key: "city_poti",    en: "Poti" },
  { key: "city_gori",    en: "Gori" },
  { key: "city_akhaltsikhe", en: "Akhaltsikhe" },
];
const QUICK = ["Tbilisi", "Batumi"];
const CITY_MAX = 100; // the profile column allows 100 characters

const findCity = (value, t) => {
  const v = String(value || "").trim().toLowerCase();
  if (!v) return null;
  return CITIES.find((c) => c.en.toLowerCase() === v || t(c.key).toLowerCase() === v) || null;
};

// Cities are stored by their English name ("Tbilisi"); show them in the
// site's language. Anything else (a typed-in town) is shown as typed.
export function cityLabel(value, t) {
  if (!value) return "";
  const city = CITIES.find((c) => c.en.toLowerCase() === String(value).trim().toLowerCase());
  return city ? t(city.key) : value;
}

// A typed city that is one of the known ones ("tbilisi", "თბილისი") is saved
// as its English name, so it matches the catalog's city filter.
const normalise = (value, t) => findCity(value, t)?.en || String(value || "").trim().slice(0, CITY_MAX);

/**
 * Small city choice: [Tbilisi] [Batumi] [Other…] — "Other" opens a text box.
 * Optional everywhere: tapping the selected button again clears it.
 *   showAny    → adds an "Any city" button first (catalog filter)
 *   allowOther → false hides "Other" (the catalog filter only knows the two cities)
 */
export default function CityPicker({ value, onChange, showAny = false, allowOther = true }) {
  const { t } = useTranslation();
  const current = String(value || "");
  const isQuick = QUICK.some((c) => c.toLowerCase() === current.trim().toLowerCase());
  const [otherOpen, setOtherOpen] = useState(allowOther && !!current && !isQuick);
  const inputRef = useRef(null);

  // A value loaded later (e.g. the listing being edited) opens "Other" when needed.
  useEffect(() => {
    if (allowOther && current && !isQuick) setOtherOpen(true);
  }, [allowOther, current, isQuick]);

  const chip = (active) =>
    `h-9 px-3.5 rounded-full text-[13px] font-bold border transition-colors ${
      active ? "bg-primary border-primary text-primary-foreground" : "bg-muted border-transparent text-foreground hover:bg-muted/70"
    }`;

  const pickQuick = (en) => {
    setOtherOpen(false);
    onChange(current === en ? "" : en);
  };

  const openOther = () => {
    if (otherOpen) { setOtherOpen(false); onChange(""); return; }
    setOtherOpen(true);
    if (isQuick) onChange("");
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2" role="group">
        {showAny && (
          <button type="button" className={chip(!current && !otherOpen)} aria-pressed={!current && !otherOpen}
            onClick={() => { setOtherOpen(false); onChange(""); }}>
            {t("anyCity")}
          </button>
        )}
        {QUICK.map((en) => {
          const active = !otherOpen && current.toLowerCase() === en.toLowerCase();
          return (
            <button key={en} type="button" className={chip(active)} aria-pressed={active} onClick={() => pickQuick(en)}>
              {cityLabel(en, t)}
            </button>
          );
        })}
        {allowOther && (
          <button type="button" className={chip(otherOpen)} aria-pressed={otherOpen} onClick={openOther}>
            {t("city_other")}
          </button>
        )}
      </div>
      {allowOther && otherOpen && (
        <input
          ref={inputRef}
          type="text"
          value={cityLabel(current, t) === current ? current : cityLabel(current, t)}
          maxLength={CITY_MAX}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => {
            const v = normalise(current, t);
            if (v !== current) onChange(v);
            // Typed "Batumi" / "ბათუმი"? Show it as the Batumi button instead.
            if (QUICK.includes(v)) setOtherOpen(false);
          }}
          placeholder={t("city_other_placeholder")}
          aria-label={t("city_other_placeholder")}
          className="w-full h-11 rounded-xl bg-muted border-none px-4 text-sm font-medium outline-none focus:ring-2 focus:ring-primary/25 placeholder:text-muted-foreground"
        />
      )}
    </div>
  );
}
