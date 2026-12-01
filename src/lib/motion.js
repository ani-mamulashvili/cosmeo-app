// Cosmeo motion ("soft depth") for framer-motion: the same rules as
// src/styles/motion.css, so CSS and JavaScript animations feel like one
// product. Arrivals ease softly with no overshoot; things that slide between
// places (the language bubble, the active tab) settle on a firm spring.

export const EASE_SOFT = [0.2, 0.8, 0.2, 1];
export const EASE_STANDARD = [0.4, 0, 0.2, 1];

// Sliding indicators: settles in ~0.3 s, no visible bounce.
export const SETTLE = { type: "spring", stiffness: 520, damping: 42, mass: 0.7 };

// Pop-overs (notifications, the ⋯ menu): they unfold toward you from their
// anchor, like a card tipping up off the page, and fold away faster.
export const unfold = (origin = "top right") => ({
  initial: { opacity: 0, rotateX: -10, y: -6, scale: 0.97 },
  animate: { opacity: 1, rotateX: 0, y: 0, scale: 1, transition: { duration: 0.2, ease: EASE_SOFT } },
  exit: { opacity: 0, rotateX: -6, y: -4, scale: 0.98, transition: { duration: 0.13, ease: EASE_STANDARD } },
  style: { transformOrigin: origin, transformPerspective: 600 },
});

// Dialogs: rise from slightly below and tipped back, settle flat.
export const dialogIn = {
  initial: { opacity: 0, rotateX: 8, y: 16, scale: 0.97 },
  animate: { opacity: 1, rotateX: 0, y: 0, scale: 1, transition: { duration: 0.26, ease: EASE_SOFT } },
  exit: { opacity: 0, rotateX: 4, y: 10, scale: 0.98, transition: { duration: 0.16, ease: EASE_STANDARD } },
  style: { transformPerspective: 900, transformOrigin: "50% 100%" },
};
