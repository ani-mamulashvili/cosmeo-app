// How a lari amount is written, on the site and in link previews (one rule,
// N5 / polish #17, owner's decision 11 Dec 2026): whole amounts without
// decimals ("13"), anything else with two ("12.50"). Before, the site rounded
// 12.5 to "13" while the link preview already showed "12.50".
// Used by src/components/Price.jsx and worker/lib/sharePreview.js.
export function lariAmount(n) {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

// A price can have at most two decimals (lari and tetri): 12.5 and 12.55 are
// fine, 12.555 and 0.001 are not. Checked by the sell form and the server.
export function hasTooManyDecimals(n) {
  return Number.isFinite(n) && Math.abs(Math.round(n * 100) - n * 100) > 1e-6;
}
