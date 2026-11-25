// Ready-made header styles members can pick for their profile (Settings →
// Profile header). Shown on Profile and on their public page (/u/name).
// Keep the ids in step with migrations/0010_profile_theme.sql and
// PROFILE_THEMES in worker/routes/auth.js.
const svg = (s) => `url("data:image/svg+xml;utf8,${encodeURIComponent(s)}")`;
const STARS = svg('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><g fill="#fff"><circle cx="10" cy="12" r="1.2"/><circle cx="48" cy="30" r=".8"/><circle cx="90" cy="10" r="1.4"/><circle cx="70" cy="62" r="1"/><circle cx="20" cy="56" r=".7"/><circle cx="110" cy="44" r=".9"/><circle cx="36" cy="74" r="1.1"/></g></svg>');
const PETALS = svg('<svg xmlns="http://www.w3.org/2000/svg" width="90" height="70"><g fill="#fff" fill-opacity=".55"><ellipse cx="14" cy="16" rx="5" ry="3" transform="rotate(30 14 16)"/><ellipse cx="60" cy="10" rx="4" ry="2.5" transform="rotate(-20 60 10)"/><ellipse cx="38" cy="48" rx="5" ry="3" transform="rotate(60 38 48)"/><ellipse cx="80" cy="56" rx="4" ry="2.5" transform="rotate(10 80 56)"/></g></svg>');
const GRID = svg('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path d="M24 0H0V24" fill="none" stroke="#fff" stroke-opacity=".12"/></svg>');
const WAVES = svg('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="20"><path d="M0 10 Q20 0 40 10 T80 10" fill="none" stroke="#fff" stroke-opacity=".25" stroke-width="2"/></svg>');
const SPARKS = svg('<svg xmlns="http://www.w3.org/2000/svg" width="70" height="60"><g fill="#fff" fill-opacity=".45"><path d="M12 30l2-6 2 6-2 6z"/><path d="M50 12l1.5-4 1.5 4-1.5 4z"/><path d="M58 46l1.5-4 1.5 4-1.5 4z"/></g></svg>');

export const PROFILE_THEMES = [
  { id: "default", labelKey: "theme_default", background: null }, // the site's pastel gradient
  { id: "sakura",  labelKey: "theme_sakura",  background: `${PETALS}, linear-gradient(135deg,#ffd1e3,#f9a8d4 55%,#e879f9)` },
  { id: "neon",    labelKey: "theme_neon",    background: `${GRID}, linear-gradient(135deg,#7c3aed,#2563eb 55%,#06b6d4)` },
  { id: "galaxy",  labelKey: "theme_galaxy",  background: `${STARS}, radial-gradient(circle at 70% 30%,#6d28d9 0,transparent 55%), linear-gradient(135deg,#0b1026,#1e1b4b)` },
  { id: "fire",    labelKey: "theme_fire",    background: `${SPARKS}, linear-gradient(135deg,#f59e0b,#ef4444 55%,#be123c)` },
  { id: "ocean",   labelKey: "theme_ocean",   background: `${WAVES}, linear-gradient(135deg,#22d3ee,#0ea5e9 50%,#1d4ed8)` },
  { id: "forest",  labelKey: "theme_forest",  background: `${SPARKS}, linear-gradient(135deg,#86efac,#16a34a 55%,#14532d)` },
  { id: "gold",    labelKey: "theme_gold",    background: `${SPARKS}, linear-gradient(135deg,#fde68a,#f59e0b 55%,#b45309)` },
  { id: "mono",    labelKey: "theme_mono",    background: `${GRID}, linear-gradient(135deg,#52525b,#18181b)` },
];

// Style for the header band; null → keep the default pastel class.
export function themeStyle(id) {
  const theme = PROFILE_THEMES.find((x) => x.id === id);
  return theme?.background ? { background: theme.background } : null;
}
