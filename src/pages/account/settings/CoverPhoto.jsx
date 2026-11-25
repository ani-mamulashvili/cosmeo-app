// Settings → Cover photo: upload your own picture for the top of your
// profile (shrunk in the browser first), change it, or remove it.
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ImagePlus, Trash2, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";
import { prepareImageFile, encodeCover, IMAGE_ACCEPT, MAX_AVATAR_BYTES } from "@/lib/imageUtils";
import ProfileCover from "@/components/ProfileCover";

export function CoverPhoto() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { user, setUser } = useAuth();
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);

  async function onPick(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const prepared = await prepareImageFile(file, { maxBytes: MAX_AVATAR_BYTES });
      const { cover_url } = await api.upload.cover(await encodeCover(prepared));
      setUser({ ...user, cover_url });
    } catch (err) {
      toast({ title: t("err_generic"), description: err.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await api.upload.removeCover();
      setUser({ ...user, cover_url: null });
    } catch (err) {
      toast({ title: t("err_generic"), description: err.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-card rounded-3xl card-shadow overflow-hidden" data-testid="cover-photo">
      <div className="relative">
        <ProfileCover url={user?.cover_url} className="h-28" />
        {busy && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/20">
            <Loader2 className="h-6 w-6 text-white animate-spin" />
          </div>
        )}
      </div>
      <div className="flex items-center gap-2 px-5 pb-4 pt-1">
        <p className="flex-1 text-sm font-bold text-foreground">{t("cover_title")}</p>
        <button type="button" onClick={() => inputRef.current?.click()} disabled={busy}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-primary/10 text-primary text-xs font-bold hover:bg-primary/15 disabled:opacity-50"
          data-testid="cover-change">
          <ImagePlus className="h-3.5 w-3.5" />{user?.cover_url ? t("cover_change") : t("cover_add")}
        </button>
        {user?.cover_url && (
          <button type="button" onClick={remove} disabled={busy} aria-label={t("cover_remove")} title={t("cover_remove")}
            className="h-8 w-8 rounded-xl bg-red-50 text-red-500 flex items-center justify-center hover:bg-red-100 disabled:opacity-50"
            data-testid="cover-remove">
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <input ref={inputRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={onPick} data-testid="cover-input" />
    </div>
  );
}
