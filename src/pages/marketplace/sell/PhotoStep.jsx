// Sell form — Step 1 of 3: category and photos.
import { motion } from "framer-motion";
import { Camera, X, AlertTriangle, Star, ChevronLeft, ChevronRight } from "lucide-react";
import { MAX_IMAGES_PER_LISTING, IMAGE_ACCEPT } from "@/lib/imageUtils";
import { CATEGORIES } from "./sellOptions";

export function PhotoStep({ form }) {
  const {
    t, category, setCategory, uploadedImages, uploadErrors, imageError, uploading, isUploading,
    fileInputRef, handleFileSelect, removeImage, moveImage, makeCover, draftRestored, discardDraft,
  } = form;
  return (
    <>
      <h2 className="type-title text-foreground">{t("whatAreYouSelling")}</h2>

      {/* A half-finished listing was kept from last time */}
      {draftRestored && (
        <div className="flex items-center gap-3 rounded-2xl bg-primary/5 border border-primary/20 px-4 py-3" data-testid="draft-note">
          <p className="flex-1 text-xs font-semibold text-foreground">{t("sl_draft_restored")}</p>
          <button type="button" onClick={discardDraft} className="text-xs font-bold text-primary hover:underline shrink-0" data-testid="draft-discard">
            {t("sl_draft_discard")}
          </button>
        </div>
      )}

      <div>
        <p className="text-sm font-bold text-foreground mb-3">
          {t("photos")}
          <span className="text-error ml-1">*</span>
          <span className="text-muted-foreground font-normal ml-2 text-xs">
            {uploadedImages.length}/{MAX_IMAGES_PER_LISTING}
          </span>
          {imageError && (
            <span className="text-error font-normal ml-2 text-xs">
              {t("sl_need_photo")}
            </span>
          )}
          {isUploading && (
            <span className="text-primary font-normal ml-2 text-xs inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
              {t("sl_uploading_photos")}
            </span>
          )}
        </p>
        <input type="file" multiple accept={IMAGE_ACCEPT} className="hidden" ref={fileInputRef} onChange={handleFileSelect} />
        <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
          {uploadedImages.length < MAX_IMAGES_PER_LISTING && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className={`flex h-28 w-28 shrink-0 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed transition-colors disabled:opacity-60 ${
                imageError
                  ? "border-error/50 bg-error/5 text-error hover:bg-error/10"
                  : "border-primary/40 bg-primary/5 hover:bg-primary/10 text-primary"
              }`}
            >
              {uploading ? (
                <span className={`h-5 w-5 rounded-full border-2 animate-spin ${imageError ? "border-error/40 border-t-error" : "border-primary/40 border-t-primary"}`} />
              ) : (
                <><Camera className="h-6 w-6" /><span className="text-xs font-bold">{t("addPhoto")}</span></>
              )}
            </button>
          )}
          {uploadedImages.map((img, i) => (
            <div key={img.id ?? i} className="relative h-28 w-28 shrink-0 rounded-2xl overflow-hidden bg-muted">
              <img
                src={img.url || img.previewUrl}
                alt=""
                className="w-full h-full object-cover"
                onLoad={(e) => {
                  // Server URL loaded successfully — safe to release the blob now.
                  // Only revoke after the server URL has confirmed it loaded
                  // (not when the initial blob preview fires onLoad).
                  if (img.previewUrl && !e.target.src.startsWith("blob:")) {
                    URL.revokeObjectURL(img.previewUrl);
                  }
                }}
                onError={(e) => {
                  // Server URL failed (e.g. autoscale where the file is on a
                  // different instance, or ephemeral disk). Fall back to the
                  // local blob preview which is still alive in this session.
                  if (img.previewUrl && e.target.src !== img.previewUrl) {
                    console.warn("[sell] server URL failed, falling back to blob preview:", e.target.src);
                    e.target.src = img.previewUrl;
                  } else {
                    console.error("[sell] image failed to load:", e.target.src);
                  }
                }}
              />
              {img.status === "uploading" && (
                <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                  <span className="h-5 w-5 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                </div>
              )}
              <button type="button" onClick={() => removeImage(i)} aria-label={t("removeImageAttachment")} className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-black/50 flex items-center justify-center">
                <X className="h-3 w-3 text-white" />
              </button>
              {/* Cover badge / make cover, and move left / right */}
              {uploadedImages.length > 1 && img.status !== "uploading" && (
                <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1">
                  {i === 0 ? (
                    <span className="h-6 px-2 rounded-full bg-primary text-primary-foreground text-[10px] font-bold flex items-center gap-1" data-testid="cover-badge">
                      <Star className="h-3 w-3 fill-current" />{t("sl_cover")}
                    </span>
                  ) : (
                    <button type="button" onClick={() => makeCover(i)} aria-label={t("sl_make_cover")} title={t("sl_make_cover")}
                      className="h-6 w-6 rounded-full bg-black/50 flex items-center justify-center" data-testid={`make-cover-${i}`}>
                      <Star className="h-3 w-3 text-white" />
                    </button>
                  )}
                  <div className="flex gap-1">
                    {i > 0 && (
                      <button type="button" onClick={() => moveImage(i, i - 1)} aria-label={t("sl_move_left")}
                        className="h-6 w-6 rounded-full bg-black/50 flex items-center justify-center">
                        <ChevronLeft className="h-3.5 w-3.5 text-white" />
                      </button>
                    )}
                    {i < uploadedImages.length - 1 && (
                      <button type="button" onClick={() => moveImage(i, i + 1)} aria-label={t("sl_move_right")}
                        className="h-6 w-6 rounded-full bg-black/50 flex items-center justify-center">
                        <ChevronRight className="h-3.5 w-3.5 text-white" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
        {uploadedImages.length > 1 && (
          <p className="mt-2 text-[11px] text-muted-foreground font-medium">{t("sl_photo_order_hint")}</p>
        )}

        {uploadErrors.length > 0 && (
          <div className="mt-3 flex items-start gap-2 rounded-2xl border border-error/30 bg-error/5 p-3 text-error">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <div className="space-y-1">
              {uploadErrors.map((msg, i) => (
                <p key={i} className="text-xs font-semibold leading-relaxed break-words">{msg}</p>
              ))}
            </div>
          </div>
        )}

        {/* Real photos only — one quiet line */}
        <p className="mt-3 flex items-start gap-1.5 text-[11.5px] font-semibold text-muted-foreground leading-snug">
          <Camera className="h-3.5 w-3.5 shrink-0 mt-px text-info-ink" />
          {t("sl_real_photos")}
        </p>
      </div>

      {/* Category: small chips (one tap) */}
      <div>
        <p className="text-sm font-bold text-foreground mb-2.5">{t("category")}</p>
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <motion.button
                key={cat.id}
                type="button"
                whileTap={{ scale: 0.985 }}
                onClick={() => setCategory(cat.id)}
                aria-pressed={active}
                className={`h-10 px-3.5 rounded-full border-2 flex items-center gap-1.5 text-sm font-bold transition-colors ${
                  active ? `${cat.activeBg} ${cat.border} ${cat.text}` : "bg-card border-border/50 text-foreground hover:border-border"
                }`}
                data-testid={`cat-${cat.id}`}
              >
                <cat.icon className="h-4 w-4" />
                {t(cat.labelKey)}
              </motion.button>
            );
          })}
        </div>
      </div>
    </>
  );
}
