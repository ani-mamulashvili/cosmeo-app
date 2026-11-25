import {
  Settings, LogOut, Package, Star, Heart, ChevronRight, ShieldCheck, ScrollText, MapPin,
} from "lucide-react";
import HeaderControls from "@/components/HeaderControls";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useLocation } from "wouter";
import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useTranslation } from "react-i18next";
import VerifiedBadge from "@/components/VerifiedBadge";
import AccountTypeBadge from "@/components/AccountTypeBadge";
import { MyListings } from "@/pages/account/profile/MyListings";

// ── Main Profile Page ──────────────────────────────────────────────────────────
export default function Profile() {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const [, setLocation] = useLocation();

  const [listingsOpen, setListingsOpen] = useState(false);

  if (!user) return null;

  const initial = user.username ? user.username.slice(0, 2).toUpperCase() : "U";

  const handleLogout = () => {
    logout();
    setLocation("/login");
  };

  const section1Items = [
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
      color: "bg-yellow-100 text-yellow-600",
      href: `/u/${encodeURIComponent(user.username)}`,
    },
  ];

  const section2Items = [
    {
      title: t("safetyGuideLabel"),
      icon: ShieldCheck,
      color: "bg-green-100 text-green-600",
      href: "/terms",
    },
    {
      title: t("termsLabel"),
      icon: ScrollText,
      color: "bg-blue-100 text-blue-600",
      href: "/terms?tab=terms",
    },
  ];

  const section3Items = [
    {
      title: t("settingsLabel"),
      icon: Settings,
      color: "bg-muted text-muted-foreground",
      href: "/settings",
    },
  ];

  return (
    <div className="flex flex-col min-h-full bg-background pb-28">

      {/* Header */}
      <div className="sticky top-0 z-30 bg-card/95 backdrop-blur-xl pt-14 pb-4 px-5 max-[399px]:px-4 flex justify-between items-center gap-2 border-b border-border/20">
        <h1 className="text-3xl max-[399px]:text-2xl max-[379px]:text-xl max-[339px]:text-base font-black text-foreground min-w-0 truncate">{t("profile")}</h1>
        <HeaderControls variant="settings" />
      </div>

      <div className="p-4 pt-6 flex flex-col gap-5 md:max-w-3xl md:mx-auto md:w-full">

        {/* Profile Card */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-card rounded-[2.5rem] overflow-hidden card-shadow"
        >
          <div className="h-28 pastel-gradient" />
          <div className="flex flex-col items-center -mt-14 pb-6 px-6">
            <Avatar className="h-28 w-28 border-4 border-white shadow-xl">
              <AvatarImage src={user.avatar_url} />
              <AvatarFallback className="bg-gradient-to-br from-cta-from to-cta-to text-white text-3xl font-black">
                {initial}
              </AvatarFallback>
            </Avatar>
            <h2 className="text-2xl font-black mt-3 text-foreground flex items-center gap-1.5">
              @{user.username}
              {user.is_verified && <VerifiedBadge size={18} />}
              <AccountTypeBadge type={user.account_type} />
            </h2>
            {user.location && (
              <p className="text-sm text-muted-foreground font-medium mt-0.5 flex items-center gap-1 justify-center"><MapPin className="h-3.5 w-3.5 text-primary shrink-0" />{user.location}</p>
            )}
            <p className="text-sm font-medium text-center mt-2 max-w-[260px] text-muted-foreground leading-relaxed">
              {user.bio || t("pr_no_bio")}
            </p>

            {/* Stats — Seller Rating | Sales | Buyer Rating */}
            <div className="flex w-full justify-around mt-5 pt-5 border-t border-border/30">
              <div className="flex flex-col items-center">
                <span className="text-xl font-black text-foreground">
                  {user.rating ? Number(user.rating).toFixed(1) : t("pr_new")}
                </span>
                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mt-0.5">
                  {t("pr_seller_star")}
                </span>
                <span className="text-[9px] text-muted-foreground/70">
                  {t("pr_reviews_count", { count: user.review_count || 0 })}
                </span>
              </div>
              <div className="flex flex-col items-center">
                <span className="text-xl font-black text-foreground">{user.sales_count || 0}</span>
                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mt-0.5">
                  {t("salesLabel")}
                </span>
              </div>
              <div className="flex flex-col items-center">
                <span className="text-xl font-black text-foreground">
                  {user.buyer_rating ? Number(user.buyer_rating).toFixed(1) : t("pr_new")}
                </span>
                <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mt-0.5">
                  {t("pr_buyer_star")}
                </span>
                <span className="text-[9px] text-muted-foreground/70">
                  {t("pr_reviews_count", { count: user.buyer_review_count || 0 })}
                </span>
              </div>
            </div>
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
          <button
            onClick={() => setListingsOpen((v) => !v)}
            className="w-full flex items-center justify-between px-5 py-4 hover:bg-muted/30 transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="h-11 w-11 rounded-2xl bg-primary/10 flex items-center justify-center">
                <Package className="h-5 w-5 text-primary" />
              </div>
              <span className="font-extrabold text-base text-foreground">{t("myListings")}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={(e) => { e.stopPropagation(); setLocation("/sell"); }}
                className="px-3 py-1.5 rounded-xl bg-primary/10 text-primary text-xs font-black hover:bg-primary/20 transition-colors"
              >
                {t("pr_new_listing")}
              </button>
              <motion.div animate={{ rotate: listingsOpen ? 90 : 0 }} transition={{ duration: 0.2 }}>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </motion.div>
            </div>
          </button>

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

        {/* Section 1: Listings & Reviews */}
        <div className="flex flex-col gap-3">
          {section1Items.map((item, idx) => {
            const Icon = item.icon;
            return (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.14 + idx * 0.05 }}
                onClick={() => item.href && setLocation(item.href)}
                className={`flex items-center justify-between p-5 bg-card rounded-3xl card-shadow transition-all ${
                  item.href ? "cursor-pointer hover:-translate-y-0.5 active:scale-[0.98]" : "opacity-60 cursor-default"
                }`}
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
                  {item.href && <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                </div>
              </motion.div>
            );
          })}
        </div>

        <div className="flex items-center gap-3 px-1">
          <div className="flex-1 h-px bg-border/50" />
        </div>

        {/* Section 2: Safety & Legal */}
        <div className="flex flex-col gap-3">
          {section2Items.map((item, idx) => {
            const Icon = item.icon;
            return (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.24 + idx * 0.05 }}
                onClick={() => setLocation(item.href)}
                className="flex items-center justify-between p-5 bg-card rounded-3xl card-shadow cursor-pointer hover:-translate-y-0.5 active:scale-[0.98] transition-all"
              >
                <div className="flex items-center gap-4">
                  <div className={`h-12 w-12 rounded-2xl flex items-center justify-center ${item.color}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="font-extrabold text-base text-foreground">{item.title}</span>
                </div>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </motion.div>
            );
          })}
        </div>

        <div className="flex items-center gap-3 px-1">
          <div className="flex-1 h-px bg-border/50" />
        </div>

        {/* Section 3: Settings */}
        <div className="flex flex-col gap-3">
          {section3Items.map((item, idx) => {
            const Icon = item.icon;
            return (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.34 + idx * 0.05 }}
                onClick={() => setLocation(item.href)}
                className="flex items-center justify-between p-5 bg-card rounded-3xl card-shadow cursor-pointer hover:-translate-y-0.5 active:scale-[0.98] transition-all"
              >
                <div className="flex items-center gap-4">
                  <div className={`h-12 w-12 rounded-2xl flex items-center justify-center ${item.color}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="font-extrabold text-base text-foreground">{item.title}</span>
                </div>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </motion.div>
            );
          })}
        </div>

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
