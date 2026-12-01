import { useEffect, useRef } from "react";

// Touch screens: the card sinks (data-pressed, src/styles/motion.css) only for
// a real tap. It waits 70 ms with the finger still before pressing, and lets
// go at once if the finger moves 8 px or the browser takes over to scroll
// (pointercancel), so swiping through a grid never makes cards twitch.
const PRESS_DELAY = 70;
const SLOP = 8;
function touchPress(el) {
  let timer = 0;
  let start = null;
  const release = () => {
    clearTimeout(timer);
    timer = 0;
    start = null;
    el.removeAttribute("data-pressed");
  };
  const onDown = (e) => {
    if (e.pointerType === "mouse") return;
    start = { x: e.clientX, y: e.clientY };
    clearTimeout(timer);
    timer = setTimeout(() => el.setAttribute("data-pressed", ""), PRESS_DELAY);
  };
  const onMove = (e) => {
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > SLOP) release();
  };
  // A quick tap (finger up before the delay) still gets a short press.
  const onUp = () => {
    if (timer && !el.hasAttribute("data-pressed")) {
      clearTimeout(timer);
      el.setAttribute("data-pressed", "");
      timer = setTimeout(release, 120);
      start = null;
      return;
    }
    release();
  };
  el.addEventListener("pointerdown", onDown, { passive: true });
  el.addEventListener("pointermove", onMove, { passive: true });
  el.addEventListener("pointerup", onUp);
  el.addEventListener("pointercancel", release);
  el.addEventListener("pointerleave", release);
  return () => {
    el.removeEventListener("pointerdown", onDown);
    el.removeEventListener("pointermove", onMove);
    el.removeEventListener("pointerup", onUp);
    el.removeEventListener("pointercancel", release);
    el.removeEventListener("pointerleave", release);
    clearTimeout(timer);
  };
}

// Perspective tilt toward the pointer for a ".depth-card" (look in
// src/styles/motion.css). Only for a fine pointer that can hover (mouse,
// trackpad) and only when the visitor hasn't asked for reduced motion; touch
// screens get the CSS press effect instead. Writes CSS variables at most once
// per frame and removes every listener on unmount.
//
//   const ref = useTilt();            // max 3° by default
//   <div ref={ref} className="depth-card">…<img className="depth-photo" />…</div>
export function useTilt({ max = 3, drift = 5 } = {}) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window === "undefined") return undefined;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches) return undefined;
    if (!fine.matches) return touchPress(el);

    let frame = 0;
    let last = null;

    const paint = () => {
      frame = 0;
      if (!last) return;
      const r = el.getBoundingClientRect();
      // -0.5 … 0.5 from the card's centre
      const px = Math.min(Math.max((last.x - r.left) / r.width, 0), 1) - 0.5;
      const py = Math.min(Math.max((last.y - r.top) / r.height, 0), 1) - 0.5;
      el.style.setProperty("--tilt-x", `${(-py * 2 * max).toFixed(2)}deg`);
      el.style.setProperty("--tilt-y", `${(px * 2 * max).toFixed(2)}deg`);
      el.style.setProperty("--photo-x", `${(-px * drift).toFixed(1)}px`);
      el.style.setProperty("--photo-y", `${(-py * drift).toFixed(1)}px`);
      el.style.setProperty("--glare-x", `${((px + 0.5) * 100).toFixed(0)}%`);
      el.style.setProperty("--glare-y", `${((py + 0.5) * 100).toFixed(0)}%`);
    };

    const onMove = (e) => {
      last = { x: e.clientX, y: e.clientY };
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const onEnter = (e) => {
      el.setAttribute("data-tilting", "");
      onMove(e);
    };
    const onLeave = () => {
      last = null;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      el.removeAttribute("data-tilting");
      for (const v of ["--tilt-x", "--tilt-y", "--photo-x", "--photo-y", "--glare-x", "--glare-y"]) el.style.removeProperty(v);
    };

    el.addEventListener("pointerenter", onEnter);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    return () => {
      el.removeEventListener("pointerenter", onEnter);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [max, drift]);

  return ref;
}
