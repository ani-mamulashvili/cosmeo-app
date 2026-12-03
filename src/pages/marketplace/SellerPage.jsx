// Public member page at /u/:username: who they are, how long they've been
// here, their sales and ratings, their live listings and the reviews they got
// as a seller. Members can report or block from here.
import { useEffect, useState } from "react";
import { cityLabel } from "@/components/CityPicker";
import { useLocation, useParams, Link } from "wouter";
import { motion } from "framer-motion";
import { ChevronLeft, MapPin, Star, Ban, Package, Pencil, UserPlus, Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import ListingCard from "@/components/ListingCard";
import MemberSince from "@/components/MemberSince";
import VerifiedBadge from "@/components/VerifiedBadge";
import AccountTypeBadge from "@/components/AccountTypeBadge";
import ConfirmModal from "@/components/ConfirmModal";
import ReportSheet from "@/components/ReportSheet";
import MemberMenu from "@/components/MemberMenu";
import { api } from "@/lib/api";
import { formatDay } from "@/lib/dates";
import { useToast } from "@/hooks/useToast";
import { usePageTitle } from "@/hooks/usePageTitle";
import ProfileCover from "@/components/ProfileCover";
import { memberName } from "@/lib/memberName";

function Stars({ value }) {
  return (
    <span className="flex items-center gap-0.5" aria-label={`${value}/5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={`h-3.5 w-3.5 ${n <= value ? "fill-amber-400 text-amber-400" : "text-muted-foreground/30"}`} />
      ))}
    </span>
  );
}

function ReviewRow({ review }) {
  const { t, i18n } = useTranslation();
  const name = memberName(review.reviewer_username, t);
  const date = review.created_at
    ? formatDay(review.created_at, i18n.language)
    : "";
  return (
    <li className="flex gap-3 py-3 border-b border-border/30 last:border-none" data-testid="seller-review">
      <Avatar className="h-9 w-9 shrink-0">
        <AvatarImage src={review.reviewer_avatar} />
        <AvatarFallback className="bg-primary/10 text-primary text-xs font-black">{name.slice(0, 2).toUpperCase()}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-extrabold text-foreground truncate">{name}</p>
          <span className="text-[11px] font-medium text-muted-foreground shrink-0">{date}</span>
        </div>
        <Stars value={Number(review.rating) || 0} />
        {review.comment && <p className="text-sm text-foreground/90 font-medium leading-relaxed mt-1 break-words">{review.comment}</p>}
        {review.listing_title && (
          <p className="text-[11px] text-muted-foreground font-semibold mt-1 truncate">{review.listing_title}</p>
        )}
      </div>
    </li>
  );
}

export default function SellerPage() {
  const { username } = useParams();
  const [, setLocation] = useLocation();
  const { t } = useTranslation();
  const { toast } = useToast();
  const [profile, setProfile] = useState(null);
  const [listings, setListings] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [state, setState] = useState("loading"); // loading | ready | missing
  const [blocked, setBlocked] = useState(false);
  const [blockConfirmOpen, setBlockConfirmOpen] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [following, setFollowing] = useState(false);
  const [followers, setFollowers] = useState(0);
  const [followBusy, setFollowBusy] = useState(false);
  usePageTitle(state === "missing" ? t("sp_not_found_title") : profile ? `@${profile.username}` : null);

  useEffect(() => {
    let alive = true;
    setState("loading");
    (async () => {
      try {
        const p = await api.users.profile(username);
        const [ls, rs] = await Promise.all([
          api.listings.byUser(p.id).catch(() => []),
          api.reviews.forSeller(p.id).catch(() => []),
        ]);
        if (!alive) return;
        setProfile(p);
        setBlocked(!!p.blocked_by_me);
        setFollowing(!!p.following);
        setFollowers(Number(p.followers) || 0);
        setListings(ls.filter((l) => l.status === "active"));
        setReviews(rs);
        setState("ready");
      } catch {
        if (alive) setState("missing");
      }
    })();
    return () => { alive = false; };
  }, [username]);

  async function setBlock(block) {
    if (!profile || blockBusy) return;
    setBlockBusy(true);
    try {
      if (block) await api.blocks.block(profile.id);
      else await api.blocks.unblock(profile.id);
      setBlocked(block);
      if (block && following) { setFollowing(false); setFollowers((n) => Math.max(0, n - 1)); }
      setBlockConfirmOpen(false);
      toast({ title: t(block ? "block_done" : "unblock_done", { name: profile.username }) });
    } catch (err) {
      toast({ title: t("err_generic"), description: err.message, variant: "destructive" });
    } finally {
      setBlockBusy(false);
    }
  }

  async function toggleFollow() {
    if (!profile || followBusy) return;
    setFollowBusy(true);
    try {
      if (following) { await api.follows.unfollow(profile.id); setFollowing(false); setFollowers((n) => Math.max(0, n - 1)); }
      else { await api.follows.follow(profile.id); setFollowing(true); setFollowers((n) => n + 1); toast({ title: t("follow_done", { name: profile.username }) }); }
    } catch (err) {
      toast({ title: t("err_generic"), description: err.message, variant: "destructive" });
    } finally {
      setFollowBusy(false);
    }
  }

  const goBack = () => (window.history.length > 1 ? window.history.back() : setLocation("/home"));

  const header = (
    <div className="sticky top-0 z-30 bg-card/95 backdrop-blur-xl pt-12 pb-3 px-4 border-b border-border/20">
      <div className="flex items-center gap-2 md:max-w-3xl md:mx-auto">
        <button onClick={goBack} aria-label={t("wl_back")}
          className="h-10 w-10 rounded-full bg-muted flex items-center justify-center shrink-0 hover:bg-muted/70 transition-colors">
          <ChevronLeft className="h-5 w-5 text-foreground" />
        </button>
        <h1 className="flex-1 min-w-0 truncate text-lg font-black text-foreground">
          {profile ? `@${profile.username}` : ""}
        </h1>
        {state === "ready" && !profile.is_me && (
          <MemberMenu
            blocked={blocked}
            disabled={blockBusy}
            onReport={() => setReportOpen(true)}
            onBlock={() => setBlockConfirmOpen(true)}
            onUnblock={() => setBlock(false)}
          />
        )}
        <span className="md:hidden"><LanguageSwitcher /></span>
      </div>
    </div>
  );

  if (state === "loading") {
    return (
      <div className="flex flex-col h-full bg-background">
        {header}
        <div className="flex flex-1 items-center justify-center">
          <span className="h-6 w-6 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
        </div>
      </div>
    );
  }

  if (state === "missing") {
    return (
      <div className="flex flex-col h-full bg-background">
        {header}
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center" data-testid="seller-missing">
          <p className="text-sm font-semibold text-muted-foreground">{t("sp_not_found")}</p>
          <Link href="/home" className="rounded-2xl bg-primary/10 px-5 py-2.5 text-sm font-bold text-primary">{t("nf_home")}</Link>
        </div>
      </div>
    );
  }

  const initial = profile.username.slice(0, 2).toUpperCase();
  const stat = (value, label, sub) => (
    <div className="flex flex-col items-center min-w-0">
      <span className="text-xl font-black text-foreground">{value}</span>
      <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mt-0.5 text-center">{label}</span>
      {sub && <span className="text-[9px] text-muted-foreground">{sub}</span>}
    </div>
  );

  return (
    <div className="flex flex-col min-h-full bg-background pb-28" data-testid="seller-page">
      {header}

      <div className="p-4 pt-5 flex flex-col gap-5 md:max-w-3xl md:mx-auto md:w-full">
        {/* Who they are */}
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
          className="bg-card rounded-[2.5rem] overflow-hidden card-shadow">
          <ProfileCover url={profile.cover_url} className="h-36" />
          <div className="flex flex-col items-center -mt-12 pb-6 px-6">
            <Avatar className="h-24 w-24 border-4 border-white shadow-xl">
              <AvatarImage src={profile.avatar_url} />
              <AvatarFallback className="btn-lavender text-2xl font-black">{initial}</AvatarFallback>
            </Avatar>
            <h2 className="type-title mt-3 text-foreground flex items-center gap-1.5 flex-wrap justify-center">
              @{profile.username}
              {profile.is_verified && <VerifiedBadge size={16} />}
              <AccountTypeBadge type={profile.account_type} />
            </h2>
            {profile.location && (
              <p className="text-sm text-muted-foreground font-medium mt-0.5 flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-primary shrink-0" />{cityLabel(profile.location, t)}
              </p>
            )}
            <MemberSince createdAt={profile.created_at} sales={profile.sales_count} className="mt-1.5 justify-center" />
            <p className="text-xs font-bold text-muted-foreground mt-1" data-testid="followers-count">
              {t("followers_count", { count: followers })}
            </p>
            {!profile.is_me && !blocked && (
              <button
                type="button"
                onClick={toggleFollow}
                disabled={followBusy}
                className={`mt-3 h-10 px-6 rounded-full text-sm font-black flex items-center gap-1.5 transition-colors disabled:opacity-60 ${
 following ?"bg-muted text-foreground hover:bg-muted/70":"btn-lavender hover:opacity-90"
 }`}
                data-testid="follow-btn"
              >
                {following ? <><Check className="h-4 w-4" />{t("following_btn")}</> : <><UserPlus className="h-4 w-4" />{t("follow_btn")}</>}
              </button>
            )}
            {profile.bio && (
              <p className="text-sm font-medium text-center mt-2 max-w-[300px] text-muted-foreground leading-relaxed break-words">{profile.bio}</p>
            )}
            <div className="grid grid-cols-3 gap-2 w-full mt-5 pt-5 border-t border-border/30">
              {stat(profile.rating ? Number(profile.rating).toFixed(1) : t("pr_new"), t("pr_seller_star"),
                t("pr_reviews_count", { count: profile.review_count || 0 }))}
              {stat(profile.sales_count || 0, t("salesLabel"))}
              {stat(profile.active_listings || 0, t("sp_active"))}
            </div>
            {/* How sellers rated them as a buyer (shown once there is a rating). */}
            {Number(profile.buyer_review_count) > 0 && (
              <p className="mt-3 text-xs font-bold text-muted-foreground" data-testid="buyer-rating">
                {t("seller_buyer_rating", { rating: Number(profile.buyer_rating).toFixed(1), count: Number(profile.buyer_review_count) })}
              </p>
            )}
            {profile.is_me && (
              <div className="w-full mt-5 flex flex-col items-center gap-2">
                <p className="text-xs text-muted-foreground font-medium text-center">{t("sp_this_is_you")}</p>
                <button onClick={() => setLocation("/settings")}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary/10 text-primary text-xs font-bold hover:bg-primary/15">
                  <Pencil className="h-3.5 w-3.5" />{t("editProfile")}
                </button>
              </div>
            )}
          </div>
        </motion.div>

        {blocked && (
          <div className="flex items-center gap-3 rounded-2xl border border-error/30 bg-error/5 p-4" data-testid="seller-blocked">
            <Ban className="h-5 w-5 text-error shrink-0" />
            <p className="flex-1 text-xs font-semibold text-foreground leading-relaxed">{t("sp_blocked_note", { name: profile.username })}</p>
            <button onClick={() => setBlock(false)} disabled={blockBusy}
              className="px-3 py-1.5 rounded-xl bg-card border border-border text-xs font-bold text-foreground shrink-0 disabled:opacity-60">
              {t("unblock")}
            </button>
          </div>
        )}

        {/* Their listings */}
        {!blocked && (
          <section>
            <h3 className="text-base font-black text-foreground mb-3 px-1">
              {t("sp_listings")} {listings.length > 0 && <span className="text-muted-foreground font-bold">({listings.length})</span>}
            </h3>
            {listings.length === 0 ? (
              <div className="bg-card rounded-3xl card-shadow p-8 flex flex-col items-center text-center">
                <Package className="h-8 w-8 text-muted-foreground/40 mb-2" />
                <p className="text-sm font-semibold text-muted-foreground">{t("sp_no_listings")}</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                {listings.map((l, i) => <ListingCard key={l.id} listing={l} index={i} />)}
              </div>
            )}
          </section>
        )}

        {/* Reviews they received as a seller */}
        <section>
          <h3 className="text-base font-black text-foreground mb-3 px-1">
            {t("sp_reviews")} {reviews.length > 0 && <span className="text-muted-foreground font-bold">({reviews.length})</span>}
          </h3>
          <div className="bg-card rounded-3xl card-shadow px-4 py-1">
            {reviews.length === 0 ? (
              <p className="py-6 text-center text-sm font-semibold text-muted-foreground">{t("sp_no_reviews")}</p>
            ) : (
              <ul>{reviews.map((r) => <ReviewRow key={r.id} review={r} />)}</ul>
            )}
          </div>
        </section>
      </div>

      <ConfirmModal
        open={blockConfirmOpen}
        variant="destructive"
        icon={Ban}
        title={t("block_confirm_title", { name: profile.username })}
        description={t("block_confirm_body")}
        confirmLabel={t("block_btn_label")}
        loading={blockBusy}
        onCancel={() => setBlockConfirmOpen(false)}
        onConfirm={() => setBlock(true)}
      />
      <ReportSheet open={reportOpen} onClose={() => setReportOpen(false)} reportedUserId={profile.id} />
    </div>
  );
}
