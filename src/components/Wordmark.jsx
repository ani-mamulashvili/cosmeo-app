import { useId } from "react";
import { WORDMARK } from "@/lib/brand";

/**
 * The "cosmeo" wordmark — always lowercase, round Nunito Black letters, drawn
 * as one shape (src/lib/brand.js) so it looks the same everywhere.
 *
 *   tone="brand" (default): soft lavender → light blue gradient
 *   tone="white": plain white, for dark photos
 *   tone="ink":   deep navy, for pastel / signature-gradient backgrounds
 *
 * Height comes from className (e.g. "h-7"); the width follows.
 * In sentences, write the name as plain text "Cosmeo" instead.
 */
export default function Wordmark({ className = "h-7", tone = "brand", title = "cosmeo" }) {
  const id = useId().replace(/:/g, "");
  const fill = tone === "white" ? "#fff" : tone === "ink" ? "hsl(var(--on-pastel))" : `url(#wm-${id})`;
  const a11y = title ? { role: "img", "aria-label": title } : { "aria-hidden": true };
  return (
    <svg viewBox={WORDMARK.viewBox} className={`w-auto ${className}`} {...a11y}>
      {tone === "brand" && (
        <defs>
          <linearGradient id={`wm-${id}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--logo-a)" />
            <stop offset="100%" stopColor="var(--logo-b)" />
          </linearGradient>
        </defs>
      )}
      <path d={WORDMARK.d} fill={fill} />
    </svg>
  );
}
