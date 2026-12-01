import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useState, useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { ChevronLeft, MapPin, Check, Camera } from "lucide-react";
import { useLocation } from "wouter";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";
import { api } from "@/lib/api";
import { prepareImageFile, encodeAvatar, IMAGE_ACCEPT } from "@/lib/imageUtils";
import { useTranslation } from "react-i18next";
import DeleteAccountModal from "@/components/DeleteAccountModal";
import { BlockedMembers } from "@/pages/account/settings/BlockedMembers";
import { MessageEmails } from "@/pages/account/settings/MessageEmails";
import { CoverPhoto } from "@/pages/account/settings/CoverPhoto";
import { LookPicker } from "@/pages/account/settings/LookPicker";
import { AccountSecurity } from "@/pages/account/settings/AccountSecurity";
import { USERNAME_PATTERN, USERNAME_MAX, usernameProblem } from "../../../shared/usernameRules.js";

const GEO_CITIES = [
  "Tbilisi", "Kutaisi", "Batumi", "Rustavi",
  "Gori", "Zugdidi", "Poti", "Akhaltsikhe",
];

export default function Settings() {
  const { user, setUser } = useAuth();
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [saved, setSaved] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const { t } = useTranslation();

  const schema = z.object({
    username: z
      .string()
      .min(2, t("usernameMin"))
      .regex(USERNAME_PATTERN, t("usernamePattern"))
      // 15 at most — a longer name from before the limit may stay as it is.
      .refine((v) => usernameProblem(v, { current: user?.username }) !== "long", t("usernameMax"))
      .refine((v) => usernameProblem(v, { current: user?.username }) !== "reserved", t("usernameReserved")),
    bio: z.string().max(200, t("bioMax")),
    location: z.string(),
    account_type: z.enum(["cosplayer", "maker", "studio"]),
  });

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting, isDirty },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      username: user?.username || "",
      bio: user?.bio || "",
      location: user?.location || "",
      account_type: user?.account_type || "cosplayer",
    },
  });

  const bioValue = watch("bio") || "";

  // ── Avatar upload state — MUST be declared before any early return ──────
  const avatarInputRef = useRef(null);
  const [pendingAvatarFile, setPendingAvatarFile] = useState(null);
  const [avatarPreview, setAvatarPreview]         = useState(null);
  const [isConverting, setIsConverting]           = useState(false);

  // Revoke the object URL when the preview is replaced or component unmounts
  useEffect(() => {
    return () => { if (avatarPreview) URL.revokeObjectURL(avatarPreview); };
  }, [avatarPreview]);

  if (!user) return null;

  const initial = user.username?.slice(0, 2).toUpperCase() || "U";

  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setIsConverting(true);
    try {
      // Checked and shrunk to max 512 px now, so a problem shows right away
      // and the preview is exactly what will be uploaded.
      const prepared = await encodeAvatar(await prepareImageFile(file));
      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
      setAvatarPreview(URL.createObjectURL(prepared));
      setPendingAvatarFile(prepared);
    } catch (err) {
      toast({ title: t("set_photo_failed"), description: err.message, variant: "destructive" });
    } finally {
      setIsConverting(false);
    }
  };

  const onSubmit = async (data) => {
    try {
      let newAvatarUrl = null;

      if (pendingAvatarFile) {
        const { avatar_url } = await api.upload.avatar(pendingAvatarFile);
        newAvatarUrl = avatar_url;
      }

      const updated = await api.auth.updateMe({
        username: data.username.trim(),
        bio: data.bio,
        location: data.location || null,
        account_type: data.account_type,
      });

      const merged = newAvatarUrl ? { ...updated, avatar_url: newAvatarUrl } : updated;
      setUser(merged);
      reset({
        username: merged.username,
        bio: merged.bio || "",
        location: merged.location || "",
        account_type: merged.account_type || "cosplayer",
      });

      setPendingAvatarFile(null);
      setAvatarPreview(null);
      setSaved(true);
      toast({ title: t("profileUpdated"), description: t("changesSavedDesc") });
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      toast({ title: t("couldNotSave"), description: err.message, variant: "destructive" });
    }
  };

  return (
    <div className="flex flex-col min-h-full bg-background pb-28">

      {/* ── Sticky header ─────────────────────────────────────────── */}
      <div className="sticky top-0 z-30 bg-card/95 backdrop-blur-xl pt-12 pb-4 px-5 border-b border-border/20">
        <div className="flex items-center gap-3 md:max-w-2xl md:mx-auto">
          <button
            type="button"
            onClick={() => window.history.length > 1 ? window.history.back() : setLocation("/profile")}
            className="h-11 w-11 rounded-full bg-muted flex items-center justify-center hover:bg-muted/70 transition-colors shrink-0"
          >
            <ChevronLeft className="h-5 w-5 text-foreground" />
          </button>
          <h1 className="type-title text-foreground flex-1">{t("editProfile")}</h1>
        </div>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-5 p-5 pt-6 md:max-w-2xl md:mx-auto md:w-full">

        {/* ── Avatar ───────────────────────────────────────────────── */}
        <div className="flex flex-col items-center gap-2 py-3">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => avatarInputRef.current?.click()}
            className="relative focus:outline-none group"
            data-testid="button-avatar-upload"
            aria-label={t("set_change_photo")}
          >
            <Avatar className="h-24 w-24 border-4 border-white shadow-xl">
              <AvatarImage src={avatarPreview || user.avatar_url} />
              <AvatarFallback className="btn-lavender text-2xl font-black">
                {initial}
              </AvatarFallback>
            </Avatar>
            <div className={`absolute -bottom-1 -right-1 h-8 w-8 rounded-full flex items-center justify-center shadow-md transition-all ${pendingAvatarFile ? "bg-secondary" : "bg-primary"} group-hover:opacity-80`}>
              <Camera className="h-3.5 w-3.5 text-primary-foreground" />
            </div>
            {((isSubmitting && pendingAvatarFile) || isConverting) && (
              <div className="absolute inset-0 rounded-full bg-black/30 flex items-center justify-center">
                <div className="h-5 w-5 rounded-full border-2 border-white border-t-transparent animate-spin" />
              </div>
            )}
          </button>
          <input
            ref={avatarInputRef}
            type="file"
            accept={IMAGE_ACCEPT}
            className="hidden"
            onChange={handleAvatarChange}
            data-testid="input-avatar-file"
          />
          {/* Only say something when there is something to say. */}
          {(isConverting || pendingAvatarFile) && (
            <p className="text-xs text-muted-foreground font-medium">
              {isConverting ? t("set_preparing_photo") : t("newPhotoSelected", "New photo selected — tap Save")}
            </p>
          )}
        </div>

        {/* ── Profile info card ─────────────────────────────────────── */}
        <div className="bg-card rounded-3xl card-shadow p-5 flex flex-col gap-5">

          {/* Username */}
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-bold text-foreground">{t("username")}</label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground font-semibold text-sm select-none">
                @
              </span>
              <Input
                {...register("username")}
                maxLength={Math.max(USERNAME_MAX, user.username?.length || 0)}
                aria-invalid={!!errors.username}
                placeholder="your_handle"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="pl-8 h-12 rounded-xl bg-muted border-none text-sm font-medium focus-visible:ring-2 focus-visible:ring-primary/30"
              />
            </div>
            {errors.username && (
              <p className="text-xs text-error font-medium">{errors.username.message}</p>
            )}
          </div>

          {/* Bio */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <label className="text-sm font-bold text-foreground">
                {t("bio")}
                <span className="text-muted-foreground font-normal ml-2 text-xs">{t("optional")}</span>
              </label>
              {/* The counter only appears near the limit. */}
              {bioValue.length > 150 && (
                <span className={`text-xs font-bold ${bioValue.length > 180 ? "text-blush-ink" : "text-muted-foreground"}`}>
                  {bioValue.length}/200
                </span>
              )}
            </div>
            <textarea
              {...register("bio")}
              aria-invalid={!!errors.bio}
              placeholder={t("bioPlaceholder")}
              rows={3}
              className="w-full rounded-xl bg-muted border-none p-3.5 text-sm font-medium resize-none outline-none focus:ring-2 focus:ring-primary/25 placeholder:text-muted-foreground transition-shadow leading-relaxed"
            />
            {errors.bio && (
              <p className="text-xs text-error font-medium">{errors.bio.message}</p>
            )}
          </div>

          {/* City dropdown */}
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-bold text-foreground flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-primary" />
              {t("cityLabel")}
            </label>
            <div className="relative">
              <select
                {...register("location")}
                aria-invalid={!!errors.location}
                className="w-full h-12 rounded-xl bg-muted border-none px-4 text-sm font-medium outline-none focus:ring-2 focus:ring-primary/25 transition-shadow appearance-none cursor-pointer text-foreground"
              >
                <option value="">{t("selectYourCity")}</option>
                {GEO_CITIES.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </select>
              <div className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2">
                <svg width="12" height="7" viewBox="0 0 12 7" fill="none">
                  <path d="M1 1L6 6L11 1" stroke="#605D76" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </div>
            </div>
            {errors.location && (
              <p className="text-xs text-error font-medium">{errors.location.message}</p>
            )}
          </div>
        </div>

        {/* ── I am a… (cosplayer / crafter / shop; stored as "studio") ─── */}
        <div className="bg-card rounded-3xl card-shadow p-5 flex flex-col gap-3" data-testid="account-type-card">
          <p className="text-sm font-bold text-foreground">{t("acct_title")}</p>
          <div className="grid grid-cols-3 gap-2">
            {["cosplayer", "maker", "studio"].map((type) => (
              <label
                key={type}
                className={`min-h-11 rounded-xl text-[11px] sm:text-xs font-bold border-2 px-0.5 py-2 leading-tight flex items-center justify-center text-center cursor-pointer transition-colors ${
                  watch("account_type") === type
                    ? "bg-secondary/10 border-secondary text-secondary"
                    : "bg-muted border-transparent text-foreground hover:border-border"
                }`}
              >
                <input type="radio" value={type} {...register("account_type")} className="sr-only" data-testid={`acct-${type}`} />
                {t(`acct_${type}`)}
              </label>
            ))}
          </div>
        </div>

        {/* ── Cover photo (your own picture at the top of your profile) ── */}
        <CoverPhoto />

        {/* ── Site colours: new or classic look (this device only) ───── */}
        <LookPicker />

        {/* ── Email me about new messages ────────────────────────────── */}
        <MessageEmails />

        {/* ── Blocked members ────────────────────────────────────────── */}
        <BlockedMembers />

        {/* ── Account security: change password, sign out everywhere ─── */}
        <AccountSecurity />

        {/* ── Account email (read-only) ─────────────────────────────── */}
        <div className="bg-card rounded-3xl card-shadow px-5 py-4 flex items-center justify-between gap-3">
          <span className="text-sm font-medium text-muted-foreground shrink-0">{t("email")}</span>
          <span className="flex items-center gap-1.5 min-w-0">
            <span className="text-sm font-bold text-foreground truncate">{user.email}</span>
            {user.email_verified ? (
              <Check className="h-4 w-4 text-green-600 shrink-0" aria-label={t("verified")} />
            ) : (
              <span className="text-[11px] font-bold bg-info-soft text-info-ink px-2 py-0.5 rounded-full shrink-0">{t("pending")}</span>
            )}
          </span>
        </div>

        {/* ── Save button ───────────────────────────────────────────── */}
        <motion.div whileTap={{ scale: 0.97 }}>
          <Button
            type="submit"
            disabled={isSubmitting || (!isDirty && !pendingAvatarFile && !saved)}
            className={`w-full h-14 rounded-2xl text-base font-bold shadow-md transition-all duration-300 ${
              saved
                ? "bg-green-500 hover:bg-green-500 text-primary-foreground shadow-green-200"
                : "bg-primary hover:bg-primary/90 text-primary-foreground"
            }`}
          >
            {isSubmitting ? (
              <span className="flex items-center gap-2.5">
                <span className="h-4 w-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                {t("saving")}
              </span>
            ) : saved ? (
              <span className="flex items-center gap-2.5">
                <Check className="h-5 w-5" />
                {t("changesSaved")}
              </span>
            ) : (
              t("saveChanges")
            )}
          </Button>
        </motion.div>


        {/* ── Delete account: a quiet link; the window that opens explains it ── */}
        <button
          type="button"
          onClick={() => setDeleteModalOpen(true)}
          className="mx-auto mt-4 text-xs font-bold text-red-500/80 hover:text-red-600 hover:underline"
          data-testid="button-delete-account"
        >
          {t("deleteMyAccount", "Delete my account")}
        </button>

      </form>

      <DeleteAccountModal open={deleteModalOpen} onOpenChange={setDeleteModalOpen} />
    </div>
  );
}
