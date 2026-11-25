// Item page: small building blocks for the detail sections.

// ── Below-fold info section — glass card with icon header, hidden entirely
// when it has nothing to show (caller passes hasContent). ──────────────────
export function InfoSection({ icon: Icon, title, hasContent, children }) {
  if (!hasContent) return null;
  return (
    <div className="rounded-3xl bg-card/80 backdrop-blur-sm border border-border/40 card-shadow p-5 sm:p-6">
      <div className="flex items-center gap-2.5 mb-4">
        <div className="h-8 w-8 rounded-xl bg-gradient-to-br from-lavender-soft to-info-soft flex items-center justify-center shrink-0">
          <Icon className="h-4 w-4 text-primary" />
        </div>
        <h3 className="text-base font-black text-foreground">{title}</h3>
      </div>
      {children}
    </div>
  );
}

// Listings store condition / included items as codes (see Sell.jsx);
// show them as translated words.
export const CONDITION_KEYS = { new: "sl_cond_new", like_new: "sl_cond_like_new", good: "sl_cond_good", minor_wear: "sl_cond_minor" };

export const INCLUDED_ITEM_KEYS = { costume: "sl_inc_costume", wig: "sl_inc_wig", shoes: "sl_inc_shoes", props: "sl_inc_props", armor: "sl_inc_armor", accessories: "sl_inc_accessories", other: "sl_inc_other" };

export const labelFor = (t, keys, code) => (keys[code] ? t(keys[code]) : code);

export function DetailRow({ label, value }) {
  if (!value) return null;
  return (
    <div className="flex items-center justify-between gap-4 py-2 border-b border-border/30 last:border-b-0">
      <span className="text-sm font-bold text-muted-foreground">{label}</span>
      <span className="text-sm font-extrabold text-foreground text-right">{value}</span>
    </div>
  );
}
