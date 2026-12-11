import {
  Settings, LogOut, Package, Star, Heart, ChevronRight, ShieldCheck, MapPin, LayoutDashboard, Moon,
} from "lucide-react";
import { useTheme } from "@/context/ThemeContext";
import { cityLabel } from "@/components/CityPicker";
import HeaderControls from "@/components/HeaderControls";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { Link, useLocation } from "wouter";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { motion, AnimatePresence } from "framer-motion";
import { useTranslation } from "react-i18next";
import VerifiedBadge from "@/components/VerifiedBadge";
import AccountTypeBadge from "@/components/AccountTypeBadge";
import { MyListings } from "@/pages/account/profile/MyListings";
import { FollowingList } from "@/pages/account/profile/FollowingList";
import ProfileCover from "@/components/ProfileCover";

// ── Main Profile Page ──────────────────────────────────────────────────────────
export default function Profile() {
  const { t } = useTranslation();
  const { user, logout, isAdminSession } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [, setLocation] = useLocation();

  const [listingsOpen, setListingsOpen] = useState(false);
  // The public profile's numbers (active listings, buyer rating), so this card
  // shows the same as the member's public page (C17).
  const [publicProfile, setPublicProfile] = useState(null);
  const username = user?.username;
  useEffect(() => {
    if (!username) return undefined;
    let alive = true;
    api.users.profile(username).then((p) => { if (alive) setPublicProfile(p); }).catch(() => {});
    return () => { alive = false; };
  }, [username]);

  if (!user) return null;

  const initial = user.username ? user.username.slice(0, 2).toUpperCase() : "U";

  const handleLogout = () => {
    logout();
    setLocation("/login");
  };

  // One short menu. Settings is the "Edit profile" button above it.
  const menuItems = [
    {
      title: t("wishlistLabel"),
      icon: Heart,
      color: "bg-secondary/10 text-secondary",
      href: "/wishlist",
    },
    {
      title: t("reviewsCount"),
      icon: Star,
      count: user.review_count || null,
      color: "bg-gold-soft text-gold-ink",
      href: `/u/${encodeURIComponent(user.username)}`,
    },
    {
      title: t("pr_safety_rules"),
      icon: ShieldCheck,
      color: "bg-green-100 text-green-600",
      href: "/terms",
    },
    // Admins during an admin session: the same way in on phones and computers (C3).
    ...(user.is_admin && isAdminSession ? [{
      title: t("adminPanel"),
      icon: LayoutDashboard,
      color: "bg-primary/10 text-primary",
      href: "/admin",
    }] : []),
  ];

  return (
    <div className="flex flex-col min-h-full bg-background pb-28">

      {/* Header */}
      <div className="page-header" data-page-header>
        <div className="page-col-narrow flex justify-between items-center gap-2">
          <h1 className="type-title text-foreground min-w-0 truncate max-[339px]:text-lg">{t("profile")}</h1>
          <HeaderControls variant="plain" />
        </div>
      </div>

      <div className="p-4 pt-6 flex flex-col gap-5 page-col-narrow">

        {/* Profile Card */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-card rounded-[2.5rem] overflow-hidden card-shadow"
        >
          <ProfileCover url={user.cover_url} className="h-36" />
          <div className="flex flex-col items-center -mt-14 pb-6 px-6">
            <Avatar className="h-28 w-28 border-4 border-white shadow-xl">
              <AvatarImage src={user.avatar_url} />
              <AvatarFallback className="btn-lavender text-3xl font-black">
                {initial}
              </AvatarFallback>
            </Avatar>
            <h2 className="type-title mt-3 text-foreground flex items-center gap-1.5">
              @{user.username}
              {user.is_verified && <VerifiedBadge size={18} />}
              <AccountTypeBadge type={user.account_type} />
            </h2>
            {user.location && (
              <p className="text-sm text-muted-foreground font-medium mt-0.5 flex items-center gap-1 justify-center"><MapPin className="h-3.5 w-3.5 text-primary shrink-0" />{cityLabel(user.location, t)}</p>
            )}
            {user.bio && (
              <p className="text-sm font-medium text-center mt-2 max-w-[260px] text-muted-foreground leading-relaxed">{user.bio}</p>
            )}

            {/* Stats: seller rating | sales | active listings, as on the public page (C17) */}
            <div className="grid grid-cols-3 gap-2 w-full mt-5 pt-5 border-t border-border/30" data-testid="profile-stats">
              <div className="flex flex-col items-center min-w-0">
                <span className="text-xl font-black text-foreground">
                  {user.rating ? Number(user.rating).toFixed(1) : t("pr_new")}
                </span>
                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mt-0.5 text-center">
                  {t("pr_seller_star")}
                </span>
                <span className="text-[9px] text-muted-foreground">
                  {t("pr_reviews_count", { count: user.review_count || 0 })}
                </span>
              </div>
              <div className="flex flex-col items-center min-w-0">
                <span className="text-xl font-black text-foreground">{user.sales_count || 0}</span>
                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mt-0.5 text-center">
                  {t("salesLabel")}
                </span>
              </div>
              <div className="flex flex-col items-center min-w-0">
                <span className="text-xl font-black text-foreground">{publicProfile ? publicProfile.active_listings || 0 : "…"}</span>
                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mt-0.5 text-center">
                  {t("sp_active")}
                </span>
              </div>
            </div>
            {Number(publicProfile?.buyer_review_count) > 0 && (
              <p className="mt-3 text-xs font-bold text-muted-foreground" data-testid="buyer-rating">
                {t("seller_buyer_rating", { rating: Number(publicProfile.buyer_rating).toFixed(1), count: Number(publicProfile.buyer_review_count) })}
              </p>
            )}
          </div>
        </motion.div>

        {/* Edit Profile */}
        <button
          onClick={() => setLocation("/settings")}
          className="w-full h-12 rounded-2xl border-2 border-primary/30 text-primary font-bold text-sm hover:bg-primary/5 transition-colors flex items-center justify-center gap-2"
        >
          <Settings className="h-4 w-4" />
          {t("editProfileSettings")}
        </button>

        {/* My Listings */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.12 }}
          className="bg-card rounded-[2rem] card-shadow overflow-hidden"
        >
          {/* A button inside a button is invalid HTML, so "+ New" sits beside
              the open/close button; that button's ::after still covers the
              whole row, so a tap anywhere else in it opens the list as before. */}
          <div className="relative w-full flex items-center justify-between px-5 py-4 hover:bg-muted/30 transition-colors">
            <button
              type="button"
              onClick={() => setListingsOpen((v) => !v)}
              aria-expanded={listingsOpen}
              className="flex items-center gap-3 text-left after:absolute after:inset-0 after:content-['']"
            >
              <div className="h-11 w-11 rounded-2xl bg-primary/10 flex items-center justify-center">
                <Package className="h-5 w-5 text-primary" />
              </div>
              <span className="font-extrabold text-base text-foreground">{t("myListings")}</span>
            </button>
            <div className="relative z-10 flex items-center gap-2 pointer-events-none">
              <button
                type="button"
                onClick={() => setLocation("/sell")}
                className="pointer-events-auto px-3 py-1.5 rounded-xl bg-primary/10 text-primary text-xs font-black hover:bg-primary/20 transition-colors"
              >
                {t("pr_new_listing")}
              </button>
              <motion.div animate={{ rotate: listingsOpen ? 90 : 0 }} transition={{ duration: 0.2 }}>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </motion.div>
            </div>
          </div>

          <AnimatePresence>
            {listingsOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.25 }}
                className="overflow-hidden"
              >
                <div className="px-4 pb-4">
                  <MyListings />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>

        {/* Members I follow */}
        <FollowingList />

        {/* Menu */}
        <div className="flex flex-col gap-3">
          {menuItems.map((item, idx) => {
            const Icon = item.icon;
            return (
              <motion.div
                key={item.href}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.14 + idx * 0.05 }}
              >
              {/* A real link: it can be opened in a new tab and is read as a link. */}
              <Link
                href={item.href}
                className="flex items-center justify-between p-5 bg-card rounded-3xl card-shadow transition-all cursor-pointer hover:-translate-y-0.5 active:scale-[0.985]"
              >
                <div className="flex items-center gap-4">
                  <div className={`h-12 w-12 rounded-2xl flex items-center justify-center ${item.color}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="font-extrabold text-base text-foreground">{item.title}</span>
                </div>
                <div className="flex items-center gap-2">
                  {item.count != null && item.count > 0 && (
                    <span className="bg-primary/10 text-primary text-xs font-black px-3 py-1.5 rounded-full">
                      {item.count}
                    </span>
                  )}
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </div>
              </Link>
              </motion.div>
            );
          })}
        </div>

        {/* Day/night on phones: here, not in the header (owner's decision,
            polish list #1; C6). Computers have the moon button in the top bar. */}
        <button
          type="button"
          role="switch"
          aria-checked={theme === "dark"}
          onClick={toggleTheme}
          data-testid="profile-theme"
          className="md:hidden flex items-center justify-between p-5 bg-card rounded-3xl card-shadow text-left transition-all hover:-translate-y-0.5 active:scale-[0.985]"
        >
          <span className="flex items-center gap-4">
            <span className="h-12 w-12 rounded-2xl flex items-center justify-center bg-primary/10 text-primary">
              <Moon className="h-5 w-5" />
            </span>
            <span className="font-extrabold text-base text-foreground">{t("pr_dark_mode")}</span>
          </span>
          {/* The on/off track: the same as the site's other switches */}
          <span aria-hidden="true" className={`w-12 h-6 rounded-full transition-colors relative shrink-0 ${theme === "dark" ? "bg-primary" : "bg-muted"}`}>
            <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-all ${theme === "dark" ? "left-7" : "left-1"}`} />
          </span>
        </button>

        {/* Log out */}
        <Button
          onClick={handleLogout}
          variant="outline"
          className="w-full h-14 rounded-2xl border-none bg-red-50 text-red-500 hover:bg-red-100 hover:text-red-600 font-bold text-base card-shadow mt-1"
        >
          <LogOut className="h-5 w-5 mr-2.5" />
          {t("logout")}
        </Button>
      </div>

    </div>
  );
}
