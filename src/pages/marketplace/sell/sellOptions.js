// Sell form: categories, example photos, brands and the step animation.
import { Shirt, Waves, Footprints, Shield, Scissors } from "lucide-react";

export const CATEGORIES = [
  { id: "outfit",   icon: Shirt,      labelKey: "cat_outfit",   bg: "bg-pink-50",   border: "border-pink-300",   text: "text-pink-600",   activeBg: "bg-pink-100"   },
  { id: "wig",      icon: Waves,      labelKey: "cat_wig",      bg: "bg-violet-50", border: "border-violet-200", text: "text-violet-500", activeBg: "bg-violet-100" },
  { id: "shoes",    icon: Footprints, labelKey: "cat_shoes",    bg: "bg-amber-50",  border: "border-amber-300",  text: "text-amber-600",  activeBg: "bg-amber-100"  },
  { id: "prop",     icon: Shield,     labelKey: "cat_prop",     bg: "bg-blue-50",   border: "border-blue-300",   text: "text-blue-600",   activeBg: "bg-blue-100"   },
  { id: "crafting", icon: Scissors,   labelKey: "cat_crafting", bg: "bg-green-50",  border: "border-green-300",  text: "text-green-600",  activeBg: "bg-green-100"  },
];

export const PLACEHOLDER = {
  outfit:   "https://images.unsplash.com/photo-1578632767115-351597cf2477?w=600&q=80",
  wig:      "https://images.unsplash.com/photo-1589998059171-988d887df646?w=600&q=80",
  shoes:    "https://images.unsplash.com/photo-1530103862676-de8c9debad1d?w=600&q=80",
  prop:     "https://images.unsplash.com/photo-1518611012118-696072aa579a?w=600&q=80",
  crafting: "https://images.unsplash.com/photo-1518609878373-06d740f60d8b?w=600&q=80",
};

export const BRAND_OPTIONS = [
  { id: "dokidoki_ssr",     labelKey: "brand_dokidoki_ssr" },
  { id: "dokidoki_sr",      labelKey: "brand_dokidoki_sr" },
  { id: "delusion",         labelKey: "brand_delusion" },
  { id: "uwowo",            labelKey: "brand_uwowo" },
  { id: "dragon_essence",   labelKey: "brand_dragon_essence" },
  { id: "miccostumes",      labelKey: "brand_miccostumes" },
  { id: "ezcosplay",        labelKey: "brand_ezcosplay" },
  { id: "procosplay",       labelKey: "brand_procosplay" },
  { id: "rolecosplay",      labelKey: "brand_rolecosplay" },
  { id: "selfmade",         labelKey: "brand_selfmade" },
  { id: "other",            labelKey: "brand_other" },
];

export const slide = {
  enter:  (dir) => ({ x: dir > 0 ? 50 : -50, opacity: 0 }),
  center: { x: 0, opacity: 1, transition: { duration: 0.22, ease: "easeOut" } },
  exit:   (dir) => ({ x: dir < 0 ? 50 : -50, opacity: 0, transition: { duration: 0.16, ease: "easeIn" } }),
};
