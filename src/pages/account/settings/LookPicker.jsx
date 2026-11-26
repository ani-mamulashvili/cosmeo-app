// Settings → "Site colours": the new look (lavender / light blue / light pink)
// or the classic one (the original violet → pink). Saved on this device only
// (ThemeContext, localStorage "kosmeo_look"); colours live in src/index.css.
import { useTranslation } from "react-i18next";
import { Check, Palette } from "lucide-react";
import { useTheme } from "@/context/ThemeContext";

// Fixed preview colours, so each card shows its own look whatever is active.
const LOOKS = [
  { id: "new", colors: ["#B9A7F5", "#A9D4F5", "#F5B8D6"] },
  { id: "classic", colors: ["#8854D1", "#B443B0", "#CD3595"] },
];

export function LookPicker() {
  const { t } = useTranslation();
  const { look, setLook } = useTheme();

  return (
    <div className="bg-card rounded-3xl card-shadow p-5" data-testid="look-picker">
      <p className="text-sm font-bold text-foreground flex items-center gap-1.5">
        <Palette className="h-3.5 w-3.5 text-primary" />
        {t("look_title")}
      </p>
      <p className="text-xs text-muted-foreground font-medium mt-0.5 leading-relaxed">{t("look_hint")}</p>

      <div className="grid grid-cols-2 gap-2 mt-3" role="radiogroup" aria-label={t("look_title")}>
        {LOOKS.map(({ id, colors }) => {
          const selected = look === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setLook(id)}
              className={`rounded-2xl border-2 p-2.5 text-left transition-colors ${
                selected ? "border-primary bg-primary/5" : "border-transparent bg-muted hover:border-border"
              }`}
              data-testid={`look-${id}`}
            >
              <span
                className="block h-8 rounded-xl"
                style={{ backgroundImage: `linear-gradient(120deg, ${colors[0]} 0%, ${colors[1]} 55%, ${colors[2]} 100%)` }}
                aria-hidden="true"
              />
              <span className="mt-2 flex items-center justify-between gap-1 text-xs font-bold text-foreground">
                {t(`look_${id}`)}
                {selected && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
