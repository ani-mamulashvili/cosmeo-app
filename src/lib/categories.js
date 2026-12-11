import { Shirt, Waves, Footprints, Shield, Scissors, Gem, Archive } from "lucide-react";

// The listing categories: the ONE list behind Home, the catalog and the Sell
// form, with one name each (cat_<id> in the translation files), shown on the
// item page too. It matches the server's list in worker/routes/listings.js,
// in the same order (C11: the Sell form offered 5 of the 7, so Accessories and
// Collectibles were always empty, and the pages named them differently).
// tests/worker/translations.test.mjs T6 checks this.
export const CATEGORIES = [
  { id: "outfit",       icon: Shirt },
  { id: "wig",          icon: Waves },
  { id: "shoes",        icon: Footprints },
  { id: "prop",         icon: Shield },
  { id: "crafting",     icon: Scissors },
  { id: "accessories",  icon: Gem },
  { id: "collectibles", icon: Archive },
].map((c) => ({ ...c, labelKey: `cat_${c.id}` }));
