// Item page: the photo gallery (main photo + thumbnails).

import { Tag, Package } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { motion, AnimatePresence } from "framer-motion";
import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { getThumbUrl } from "@/lib/imageUtils";

// ── Image Gallery — contained aspect-ratio hero + click-through thumbnails ──
// Never full page height: the main frame is capped by an aspect ratio, and
// thumbnails live below/beside it so a multi-photo listing never forces a
// giant scroll before any info is visible. Phones and tablets (one column):
// 4:3 and smaller thumbnails, so the title, price and button still fit on the
// first screen (P7). Computers: a square photo beside the card, never taller
// than the screen leaves below the header (15rem = header, back bar and the
// thumbnail row), so photo and thumbnails fit on the first screen (P18; the
// 4:5 photo was 741 px tall on a 1280x800 screen). The photo itself is never
// cropped to the frame (P20); a blurred copy fills the space around it.
export function ImageGallery({ images, title, isSold }) {
  const { t } = useTranslation();
  const [active, setActive] = useState(0);
  useEffect(() => { setActive(0); }, [images]);

  const hasImages = images && images.length > 0;
  const activeSrc = hasImages ? images[active] : null;

  return (
    <div>
      <div data-testid="item-photo" className="relative w-full aspect-[4/3] lg:aspect-square lg:max-h-[max(20rem,calc(100svh_-_15rem))] rounded-3xl overflow-hidden bg-muted card-shadow">
        <AnimatePresence mode="wait">
          {activeSrc ? (
            // The whole photo (never cropped: a costume keeps its head and
            // shoes, P20) on a blurred, enlarged copy that fills the frame.
            <motion.div
              key={activeSrc}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="absolute inset-0"
            >
              <img
                data-testid="item-photo-fill"
                src={activeSrc}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 h-full w-full scale-110 object-cover blur-2xl opacity-60"
              />
              <img
                data-testid="item-photo-main"
                src={activeSrc}
                alt={title}
                className="absolute inset-0 h-full w-full object-contain"
              />
            </motion.div>
          ) : (
            <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-lavender-soft to-info-soft">
              <Package className="h-16 w-16 text-muted-foreground/20" />
            </div>
          )}
        </AnimatePresence>

        {isSold && (
          <div className="absolute top-4 left-4 z-10">
            <Badge className="bg-foreground text-background border-none uppercase tracking-wider font-black px-3 py-1.5 rounded-full text-xs shadow-lg flex items-center gap-1">
              <Tag className="h-3 w-3" />{t("soldLabel")}
            </Badge>
          </div>
        )}

        {hasImages && images.length > 1 && (
          <div className="absolute bottom-3 right-3 px-2.5 py-1 rounded-full bg-black/45 backdrop-blur-md text-white text-xs font-bold tabular-nums">
            {active + 1} / {images.length}
          </div>
        )}
      </div>

      {hasImages && images.length > 1 && (
        <div className="mt-3 flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
          {images.map((src, i) => (
            <button
              key={src + i}
              type="button"
              onClick={() => setActive(i)}
              aria-label={t("gallery_photo_n", { title, n: i + 1 })}
              aria-pressed={i === active}
              className={`relative shrink-0 h-12 w-12 lg:h-[4.5rem] lg:w-[4.5rem] rounded-2xl overflow-hidden transition-all ${
                i === active
                  ? "ring-2 ring-primary ring-offset-2 ring-offset-background"
                  : "opacity-60 hover:opacity-100"
              }`}
            >
              <img src={getThumbUrl(src)} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
