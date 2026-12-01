import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useTranslation } from "react-i18next";
import { Link } from "wouter";
import { api } from "@/lib/api";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import Logo from "@/components/Logo";
import BrandMark from "@/components/BrandMark";
import InstagramLink from "@/components/InstagramLink";

// ── 4-pointed sparkle SVG ────────────────────────────────────────────────────
function Sparkle({ size = 14, color = "#B9A7F5", opacity = 0.7, style = {} }) {
  const half = size / 2;
  const thin = size * 0.08;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      style={{ display: "block", opacity, ...style }}
      aria-hidden="true"
    >
      <path
        d={`M${half},0 C${half},${half - thin} ${half + thin},${half} ${size},${half} C${half + thin},${half} ${half},${half + thin} ${half},${size} C${half},${half + thin} ${half - thin},${half} 0,${half} C${half - thin},${half} ${half},${half - thin} ${half},0 Z`}
        fill={color}
      />
    </svg>
  );
}

// ── Sparkle positions — kept in the outer ring of the page ──────────────────
const SPARKLES = [
  // top-left quadrant
  { top:  6,  left:  4,  size: 18, color: "#B9A7F5", op: 0.65, delay: "0s",    dur: "4.5s" },
  { top: 14,  left: 14,  size:  9, color: "#F5B8D6", op: 0.45, delay: "1.2s",  dur: "6s"   },
  { top:  3,  left: 28,  size: 12, color: "#A9D4F5", op: 0.35, delay: "2.8s",  dur: "5s"   },
  { top: 22,  left:  3,  size:  7, color: "#F5B8D6", op: 0.5,  delay: "0.7s",  dur: "7s"   },
  { top: 36,  left:  8,  size: 15, color: "#B9A7F5", op: 0.5,  delay: "3.5s",  dur: "5.5s" },

  // top-right quadrant
  { top:  5,  left: 72,  size: 10, color: "#F5B8D6", op: 0.55, delay: "1.5s",  dur: "5s"   },
  { top: 10,  left: 85,  size: 20, color: "#B9A7F5", op: 0.6,  delay: "0s",    dur: "4s"   },
  { top:  2,  left: 91,  size:  8, color: "#F5B8D6", op: 0.4,  delay: "2s",    dur: "6.5s" },
  { top: 20,  left: 94,  size: 13, color: "#A9D4F5", op: 0.4,  delay: "3.2s",  dur: "5s"   },
  { top: 32,  left: 88,  size:  7, color: "#F5B8D6", op: 0.5,  delay: "0.5s",  dur: "7s"   },

  // bottom-left quadrant
  { top: 64,  left:  5,  size: 16, color: "#F5B8D6", op: 0.55, delay: "1.8s",  dur: "5.5s" },
  { top: 75,  left: 14,  size:  9, color: "#B9A7F5", op: 0.45, delay: "3s",    dur: "4.5s" },
  { top: 85,  left:  4,  size: 12, color: "#F5B8D6", op: 0.4,  delay: "0.4s",  dur: "6s"   },
  { top: 93,  left: 22,  size:  8, color: "#A9D4F5", op: 0.35, delay: "2.2s",  dur: "5s"   },
  { top: 58,  left: 10,  size: 10, color: "#B9A7F5", op: 0.4,  delay: "4s",    dur: "7s"   },

  // bottom-right quadrant
  { top: 62,  left: 90,  size: 14, color: "#A9D4F5", op: 0.5,  delay: "1s",    dur: "5s"   },
  { top: 78,  left: 84,  size: 20, color: "#B9A7F5", op: 0.55, delay: "2.6s",  dur: "4s"   },
  { top: 88,  left: 92,  size:  9, color: "#F5B8D6", op: 0.45, delay: "0.2s",  dur: "6s"   },
  { top: 96,  left: 74,  size: 12, color: "#F5B8D6", op: 0.4,  delay: "3.8s",  dur: "5.5s" },
  { top: 70,  left: 96,  size:  7, color: "#B9A7F5", op: 0.35, delay: "1.6s",  dur: "7s"   },

  // mid-sides — far enough from center
  { top: 47,  left:  2,  size: 11, color: "#F5B8D6", op: 0.4,  delay: "0.9s",  dur: "6s"   },
  { top: 50,  left: 97,  size:  9, color: "#B9A7F5", op: 0.4,  delay: "2.4s",  dur: "5.5s" },
];

// ── Tiny glitter dots ────────────────────────────────────────────────────────
const DOTS = [
  { top:  9,  left: 42,  size: 2.5, color: "#B9A7F5", delay: "0.3s",  dur: "5s"  },
  { top: 18,  left: 62,  size: 2,   color: "#F5B8D6", delay: "1.4s",  dur: "7s"  },
  { top: 30,  left: 78,  size: 1.5, color: "#A9D4F5", delay: "2.1s",  dur: "6s"  },
  { top: 42,  left: 18,  size: 2,   color: "#F5B8D6", delay: "3.3s",  dur: "8s"  },
  { top: 56,  left: 32,  size: 2.5, color: "#B9A7F5", delay: "0.8s",  dur: "5.5s"},
  { top: 68,  left: 55,  size: 2,   color: "#F5B8D6", delay: "1.9s",  dur: "7s"  },
  { top: 80,  left: 42,  size: 1.5, color: "#A9D4F5", delay: "0.1s",  dur: "6.5s"},
  { top: 91,  left: 60,  size: 2,   color: "#B9A7F5", delay: "2.7s",  dur: "5s"  },
  { top: 15,  left: 36,  size: 1.5, color: "#F5B8D6", delay: "3.9s",  dur: "7.5s"},
  { top: 72,  left: 72,  size: 2,   color: "#B9A7F5", delay: "1.1s",  dur: "6s"  },
  { top: 48,  left: 64,  size: 1.5, color: "#F5B8D6", delay: "4.2s",  dur: "5s"  },
  { top: 25,  left: 48,  size: 2,   color: "#A9D4F5", delay: "2.5s",  dur: "8s"  },
];

// ── Decorative constellation clusters ────────────────────────────────────────
const CLUSTERS = [
  { cx: 8,  cy: 48,  r: 18 },
  { cx: 92, cy: 45,  r: 16 },
  { cx: 18, cy: 88,  r: 14 },
  { cx: 82, cy: 15,  r: 16 },
];

function ConstellationCluster({ cx, cy, r }) {
  const pts = [
    { dx: 0,        dy: -r,       size: 2,   op: 0.25 },
    { dx:  r * 0.7, dy:  r * 0.5, size: 1.5, op: 0.2  },
    { dx: -r * 0.6, dy:  r * 0.6, size: 1.5, op: 0.2  },
  ];
  return (
    <>
      {pts.map((p, i) => (
        <div
          key={i}
          className="pointer-events-none absolute rounded-full"
          style={{
            top:  `calc(${cy}% + ${p.dy}px)`,
            left: `calc(${cx}% + ${p.dx}px)`,
            width:  p.size,
            height: p.size,
            background: "#B9A7F5",
            opacity: p.op,
            transform: "translate(-50%, -50%)",
          }}
        />
      ))}
    </>
  );
}

// ── Ambient ring halos ────────────────────────────────────────────────────────
const RINGS = [
  { top: "8%",  left: "5%",  size: 120, color: "#B9A7F5", op: 0.06, delay: "0s",   dur: "8s"  },
  { top: "80%", left: "88%", size: 150, color: "#F5B8D6", op: 0.05, delay: "2s",   dur: "10s" },
  { top: "55%", left: "2%",  size:  90, color: "#A9D4F5", op: 0.05, delay: "4s",   dur: "7s"  },
  { top: "15%", left: "85%", size: 100, color: "#B9A7F5", op: 0.06, delay: "1.5s", dur: "9s"  },
];

export default function WaitlistLanding() {
  const { t } = useTranslation();
  const [email, setEmail]     = useState("");
  const [status, setStatus]   = useState("idle"); // idle | submitting | success | duplicate | error

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email.trim() || status === "submitting") return;
    setStatus("submitting");
    const result = await api.waitlist.join(email.trim());
    if (result.duplicate) {
      setStatus("duplicate");
    } else if (result.ok) {
      setStatus("success");
    } else {
      setStatus("idle");
    }
  };

  const isDuplicate  = status === "duplicate";
  const isSuccess    = status === "success";
  const isSubmitting = status === "submitting";

  return (
    <div className="fixed inset-0 z-[100] flex flex-col overflow-hidden"
      style={{
        background: "linear-gradient(135deg, #0E0C22 0%, #110F26 50%, #14112E 100%)",
      }}
    >
      {/* ── Deep ambient glow blobs ─────────────────────────────────────── */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-32 -left-32 h-[500px] w-[500px] rounded-full opacity-[0.08]"
          style={{ background: "radial-gradient(circle, #B9A7F5 0%, transparent 70%)" }} />
        <div className="absolute -bottom-32 -right-16 h-[400px] w-[400px] rounded-full opacity-[0.07]"
          style={{ background: "radial-gradient(circle, #F5B8D6 0%, transparent 70%)" }} />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-[600px] w-[600px] rounded-full opacity-[0.04]"
          style={{ background: "radial-gradient(circle, #B9A7F5 0%, transparent 70%)" }} />
        <div className="absolute top-0 right-0 h-[300px] w-[300px] rounded-full opacity-[0.05]"
          style={{ background: "radial-gradient(circle, #A9D4F5 0%, transparent 70%)" }} />
        <div className="absolute bottom-0 left-0 h-[250px] w-[250px] rounded-full opacity-[0.05]"
          style={{ background: "radial-gradient(circle, #F5B8D6 0%, transparent 70%)" }} />
      </div>

      {/* ── Pulsing ring halos ─────────────────────────────────────────── */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {RINGS.map((r, i) => (
          <div
            key={i}
            className="absolute rounded-full"
            style={{
              top:  r.top,
              left: r.left,
              width:  r.size,
              height: r.size,
              border: `1px solid ${r.color}`,
              opacity: r.op,
              transform: "translate(-50%, -50%)",
              animation: `wl-pulse ${r.dur} ${r.delay} ease-in-out infinite alternate`,
            }}
          />
        ))}
      </div>

      {/* ── Constellation clusters ─────────────────────────────────────── */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {CLUSTERS.map((c, i) => (
          <ConstellationCluster key={i} {...c} />
        ))}
      </div>

      {/* ── Tiny glitter dots ─────────────────────────────────────────── */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {DOTS.map((d, i) => (
          <div
            key={i}
            className="absolute rounded-full"
            style={{
              top:    `${d.top}%`,
              left:   `${d.left}%`,
              width:  d.size,
              height: d.size,
              background: d.color,
              opacity: 0.35,
              animation: `wl-twinkle ${d.dur} ${d.delay} ease-in-out infinite alternate`,
            }}
          />
        ))}
      </div>

      {/* ── 4-pointed sparkles ─────────────────────────────────────────── */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {SPARKLES.map((s, i) => (
          <div
            key={i}
            className="absolute"
            style={{
              top:  `${s.top}%`,
              left: `${s.left}%`,
              transform: "translate(-50%, -50%)",
              animation: `wl-sparkle-float ${s.dur} ${s.delay} ease-in-out infinite alternate`,
            }}
          >
            <Sparkle size={s.size} color={s.color} opacity={s.op} />
          </div>
        ))}
      </div>

      {/* ── Scrollable content ───────────────────────────────────────────
          The background above stays still; the content scrolls, so on short
          screens (small phones, 768px-tall laptops) the waitlist button and the
          "Sign in" link are never cut off. On tall screens it stays centred. */}
      <div className="absolute inset-0 z-10 overflow-y-auto overscroll-contain no-scrollbar" data-testid="waitlist-scroll">
      <div className="flex min-h-full flex-col">

      {/* ── Top bar ───────────────────────────────────────────────────── */}
      <div className="relative z-10 flex items-center justify-between px-6 pt-6">
        <div className="logo-night"><Logo size="sm" /></div>
        <div className="flex items-center gap-2">
          <LanguageSwitcher />
        </div>
      </div>

      {/* ── Main centered content ─────────────────────────────────────── */}
      <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 py-8">
        <motion.div
          initial={{ opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-sm flex flex-col items-center text-center"
        >
          {/* Logo */}
          <motion.div
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 0.1, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
            className="mb-6 relative"
          >
            <div
              className="absolute inset-0 rounded-full opacity-20 blur-2xl"
              style={{ background: "radial-gradient(circle, #B9A7F5 0%, #F5B8D6 60%, transparent 100%)", transform: "scale(1.6)" }}
            />
            <span className="logo-night relative block"><BrandMark variant="fine" className="h-[144px] w-[144px]" /></span>
          </motion.div>

          {/* Badge pill */}
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="mb-5 inline-flex items-center gap-2 rounded-full border border-lavender/30 bg-lavender/10 px-4 py-1.5"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-lavender animate-pulse" />
            <span className="text-[11px] font-bold tracking-widest text-lavender uppercase">
              {t("waitlistComingSoon")}
            </span>
          </motion.div>

          {/* Headline */}
          <motion.h1
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.25 }}
            className="mb-4 type-display"
            style={{
              color: "#ffffff",
              textShadow: "0 0 40px rgba(185,167,245,0.3)",
            }}
          >
            {t("waitlistHeadline")}
          </motion.h1>

          {/* Subtitle */}
          <motion.p
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.32 }}
            className="mb-8 text-[14px] leading-relaxed font-medium"
            style={{ color: "rgba(255,255,255,0.55)" }}
          >
            {t("waitlistSubtitle")}
          </motion.p>

          {/* Form / success state */}
          <AnimatePresence mode="wait">
            {isSuccess ? (
              <motion.div
                key="success"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.35 }}
                className="w-full flex flex-col items-center gap-3"
              >
                <div className="flex h-16 w-16 items-center justify-center rounded-full"
                  style={{ background: "linear-gradient(135deg, #c084fc22, #f472b622)", border: "1.5px solid #c084fc55" }}>
                  <span className="text-3xl">✨</span>
                </div>
                <p className="text-[16px] font-bold" style={{ color: "#ffffff" }}>
                  {t("waitlistSuccess")}
                </p>
              </motion.div>
            ) : (
              <motion.form
                key="form"
                onSubmit={handleSubmit}
                className="w-full flex flex-col gap-3"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                <div className="relative">
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => { setEmail(e.target.value); if (isDuplicate) setStatus("idle"); }}
                    placeholder={t("waitlistEmailPlaceholder")}
                    required
                    autoComplete="email"
                    className={[
                      "w-full rounded-2xl px-5 py-4 text-[14px] font-semibold outline-none transition-all",
                      "bg-white/90 text-slate-800 placeholder-slate-500",
                      "border focus:ring-0",
                      isDuplicate
                        ? "border-blush/60 focus:border-blush"
                        : "border-white/20 focus:border-lavender/60 hover:border-white/30",
                    ].join(" ")}
                    style={{ backdropFilter: "blur(12px)" }}
                  />
                </div>

                <AnimatePresence>
                  {isDuplicate && (
                    <motion.p
                      key="dup"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      className="text-[12.5px] font-semibold text-blush-ink text-center"
                    >
                      {t("waitlistDuplicate")}
                    </motion.p>
                  )}
                </AnimatePresence>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="relative w-full overflow-hidden rounded-2xl py-4 text-[14px] font-black btn-signature transition-all disabled:opacity-70 active:scale-[0.985]"
                >
                  {!isSubmitting && (
                    <span
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background: "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.12) 50%, transparent 100%)",
                        backgroundSize: "200% 100%",
                        animation: "wl-shimmer 2.4s ease-in-out infinite",
                      }}
                    />
                  )}
                  {isSubmitting ? (
                    <span className="flex items-center justify-center gap-2">
                      <span className="h-4 w-4 rounded-full border-2 border-on-pastel/30 border-t-on-pastel animate-spin" />
                      {t("waitlistSubmitting")}
                    </span>
                  ) : (
                    t("waitlistCta")
                  )}
                </button>
              </motion.form>
            )}
          </AnimatePresence>

          {/* Privacy note */}
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.5 }}
            className="mt-6 text-[11px] font-medium"
            style={{ color: "rgba(255,255,255,0.55)" }}
          >
            {t("wl_no_spam")}
          </motion.p>

          {/* Returning members need a way back in — /login is public. */}
          <Link
            href="/login"
            className="mt-3 inline-block text-[12.5px] font-semibold underline-offset-4 hover:underline transition-colors"
            style={{ color: "rgba(195,180,248,0.85)" }}
            data-testid="link-waitlist-sign-in"
          >
            {t("alreadyHaveAccount")}
          </Link>
        </motion.div>
      </div>

      {/* ── Bottom wordmark ───────────────────────────────────────────── */}
      <div className="relative z-10 pb-8 text-center">
        <InstagramLink className="mb-1.5 text-[12.5px]" style={{ color: "rgba(195,180,248,0.9)" }} />
        <p
          className="text-[12px] font-semibold"
          style={{ color: "rgba(255,255,255,0.6)" }}
        >
          {t("brand_tagline")}
        </p>
      </div>
      </div>
      </div>

      {/* ── Keyframes ─────────────────────────────────────────────────── */}
      <style>{`
        @keyframes wl-sparkle-float {
          0%   { transform: translate(-50%, -50%) translateY(0px)   scale(1)    rotate(0deg);   }
          100% { transform: translate(-50%, -50%) translateY(-12px) scale(1.15) rotate(15deg);  }
        }
        @keyframes wl-twinkle {
          0%   { transform: scale(1);   opacity: 0.35; }
          50%  { opacity: 0.12; }
          100% { transform: scale(1.6); opacity: 0.5; }
        }
        @keyframes wl-pulse {
          0%   { transform: translate(-50%, -50%) scale(1);    opacity: 0.06; }
          100% { transform: translate(-50%, -50%) scale(1.25); opacity: 0.01; }
        }
        @keyframes wl-shimmer {
          0%   { background-position: -200% 0; }
          100% { background-position: 200% 0; }
        }
      `}</style>
    </div>
  );
}
