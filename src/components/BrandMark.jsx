import { useId } from "react";
import { MARK } from "@/lib/brand";
import { LOGO_STOP_VARS } from "@/components/logoGradient";

// The fine moon + orbit + star (traced from the original logo) for large
// sizes, e.g. the waitlist and sign-in pages.
const FINE_D = "M1110 1911 c-168 -46 -300 -155 -380 -316 l-45 -90 -85 -13 c-366 -59 -351 -234 34 -402 69 -30 87 -44 139 -105 158 -186 297 -252 512 -242 112 5 190 26 290 77 32 17 58 20 151 20 309 0 494 72 494 192 0 50 -73 126 -166 176 -83 43 -103 41 -28 -4 74 -44 132 -99 150 -142 43 -98 -114 -176 -378 -189 -145 -7 -146 -6 -94 61 33 43 73 132 65 141 -3 2 -32 -17 -64 -42 -116 -88 -173 -108 -306 -108 l-116 0 -85 42 c-143 71 -221 176 -256 342 -67 323 286 607 601 484 52 -20 118 -65 175 -116 48 -45 50 -43 21 15 -92 180 -390 283 -629 219z m-68 -145 c-116 -119 -164 -233 -165 -386 0 -133 23 -200 123 -357 8 -12 12 -24 9 -27 -7 -7 -158 42 -187 61 -73 47 -115 266 -79 410 36 140 167 296 284 337 56 20 60 9 15 -38z m-367 -338 c-10 -70 -8 -160 5 -227 14 -76 13 -81 -15 -81 -30 0 -166 72 -223 118 -94 77 -90 137 13 187 48 22 159 53 198 54 l29 1 -7 -52z m461 -511 c57 -29 148 -54 232 -65 74 -9 70 -23 -15 -46 -116 -32 -276 1 -393 83 -54 37 -104 96 -95 111 7 11 208 -51 271 -83z M525 1290 c-16 -18 -16 -20 0 -36 15 -16 18 -16 34 2 17 18 17 20 0 36 -16 15 -18 15 -34 -2z M615 1760 c-3 -6 1 -13 10 -16 19 -8 30 0 20 15 -8 14 -22 14 -30 1z M1713 1548 c-6 -7 -18 -36 -27 -65 -19 -58 -26 -66 -77 -82 -88 -28 -87 -72 2 -106 52 -20 55 -23 75 -80 35 -98 70 -101 104 -7 20 56 24 60 83 88 88 41 87 68 0 102 -63 24 -63 24 -79 80 -19 66 -30 82 -54 82 -10 0 -22 -6 -27 -12z m51 -174 c21 -21 20 -37 -4 -59 -19 -17 -21 -17 -40 0 -24 22 -25 33 -3 57 20 22 27 22 47 2z M2090 1020 c0 -5 5 -10 10 -10 6 0 10 5 10 10 0 6 -4 10 -10 10 -5 0 -10 -4 -10 -10z M1890 985 l-23 -25 23 -25 c29 -31 34 -31 55 1 15 23 15 27 0 50 -19 30 -26 30 -55 -1z M1720 695 c0 -10 7 -15 18 -13 21 4 19 22 -2 26 -10 2 -16 -3 -16 -13z";

/**
 * Cosmeo moon + star, filled with the logo gradient: mostly lavender, a small
 * warm periwinkle touch in the middle, ending in light pink (deeper shades in
 * light mode, glowing pastels in dark mode — --logo-* in index.css).
 *
 *   variant="bold" (default): chunky crescent + star, for small sizes
 *     (headers, nav, ~24–64 px). Same artwork as the favicon and app icons.
 *   variant="fine": the detailed original, for large sizes (96 px and up).
 *
 * Usage: <BrandMark className="h-10 w-10" />  ·  <BrandMark variant="fine" className="h-28 w-28" />
 */
export default function BrandMark({ className = "h-10 w-10", title = "Cosmeo", variant = "bold" }) {
  const id = useId().replace(/:/g, "");
  const gradient = (
    <linearGradient id={`bm-g-${id}`} x1="0%" y1="0%" x2="100%" y2="100%">
      {LOGO_STOP_VARS.map(([o, v]) => <stop key={o} offset={o} stopColor={v} />)}
    </linearGradient>
  );
  const a11y = title ? { role: "img", "aria-label": title } : { "aria-hidden": true };

  if (variant === "fine") {
    return (
      <svg viewBox="0 0 256 256" className={className} {...a11y}>
        <defs>{gradient}</defs>
        <g transform="translate(0 256) scale(0.1 -0.1)" fill={`url(#bm-g-${id})`}>
          <path d={FINE_D} />
        </g>
      </svg>
    );
  }

  const { moon, cut, star, spark } = MARK;
  return (
    <svg viewBox={MARK.viewBox} className={className} {...a11y}>
      <defs>
        {gradient}
        <mask id={`bm-m-${id}`} maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">
          <rect width="64" height="64" fill="#fff" />
          <circle cx={cut.cx} cy={cut.cy} r={cut.r} fill="#000" />
        </mask>
      </defs>
      <g fill={`url(#bm-g-${id})`}>
        <circle cx={moon.cx} cy={moon.cy} r={moon.r} mask={`url(#bm-m-${id})`} />
        <path d={star} />
        <circle cx={spark.cx} cy={spark.cy} r={spark.r} />
      </g>
    </svg>
  );
}
