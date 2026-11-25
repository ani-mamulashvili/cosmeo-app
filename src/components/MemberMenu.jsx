// One "⋯" button with the rarely needed actions about another member
// (Report, Block / Unblock), so headers show one quiet button instead of
// several icons. Closes on a second tap, a tap outside, or Escape.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { MoreVertical, Flag, Ban } from "lucide-react";

export default function MemberMenu({ onReport, onBlock, onUnblock, blocked = false, disabled = false }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  const item = "w-full flex items-center gap-2.5 px-4 py-3 text-sm font-bold text-left hover:bg-muted/60 transition-colors";
  const pick = (fn) => () => { setOpen(false); fn?.(); };

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("member_menu")}
        className="h-9 w-9 rounded-full bg-muted flex items-center justify-center hover:bg-muted/70 transition-colors disabled:opacity-40"
        data-testid="member-menu"
      >
        <MoreVertical className="h-4 w-4 text-foreground" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-11 z-50 w-48 overflow-hidden rounded-2xl bg-card border border-border/50 shadow-xl">
          <button role="menuitem" type="button" onClick={pick(onReport)} className={`${item} text-foreground`} data-testid="menu-report">
            <Flag className="h-4 w-4 text-muted-foreground" />{t("report_btn_label")}
          </button>
          {blocked ? (
            <button role="menuitem" type="button" onClick={pick(onUnblock)} className={`${item} text-foreground`} data-testid="menu-unblock">
              <Ban className="h-4 w-4 text-muted-foreground" />{t("unblock")}
            </button>
          ) : (
            <button role="menuitem" type="button" onClick={pick(onBlock)} className={`${item} text-red-600`} data-testid="menu-block">
              <Ban className="h-4 w-4" />{t("block_btn_label")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
