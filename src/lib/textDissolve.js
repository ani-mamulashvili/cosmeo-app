// Language change, "soft dissolve": only the WORDS on screen dissolve out and
// back in, row by row from top to bottom. Cards, buttons, chips, icons, photos
// and backgrounds stay exactly where they are, so the page never flashes or
// jumps.
//
//   requestLanguage("en", (lang) => i18n.changeLanguage(lang));
//
// Works on the text inside areas marked data-lang-fade (the page and the nav
// bars), and only on what is visible, so long pages cost nothing extra.
//
// How only the words fade:
//   • plain text (a heading, a paragraph): its opacity fades;
//   • text that sits directly in something with its own background, border or
//     shadow (a button, a chip, a badge): only its text colour fades (with any
//     small icon drawn in that colour), so the button shape itself stays put.
//     (Not -webkit-text-fill-color: browsers can't animate that one.)
//   Each element fades back to ITS OWN resting value (an inactive tab label
//   at 70% comes back to 70%, not 100%).
//
// Timing is matched to the language bubble (340 ms): the words fade out
// (≈120 ms), the language changes, and the last row of new words lands with
// the bubble. Every step waits on the frame clock or a timer, whichever comes
// first (never on "animation finished"), so the language always changes on time.
//
// Rapid taps: the LATEST tap always wins. A tap while the words are fading
// out just changes where they are going; a tap while the new words are
// fading in starts the next change from wherever each word is right now (no
// flash back to full strength). Reduced motion: the instant change.

export const BUBBLE_MS = 340; // keep equal to the bubble's transition in LanguageSwitcher
const OUT_MS = 80;            // words fade out
const ROW = 28;               // px: text within one row of this height moves together
const STEP = 6;               // ms between rows, top to bottom
const MAX_DELAY = 36;         // ms: the last rows never wait longer than this
const SWAP_AT = OUT_MS + MAX_DELAY;                    // language changes here (≈116 ms)
const IN_MS = BUBBLE_MS - SWAP_AT - MAX_DELAY;         // so the last row lands with the bubble
const EASE_OUT = "cubic-bezier(0.4, 0, 1, 1)";
const EASE_IN = "cubic-bezier(0.2, 0.8, 0.2, 1)";

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
// Wait `ms`, measured on whichever clock answers first: the display's frame
// clock (keeps the text in step with what is drawn, even when the browser
// slows timers down for a window that isn't focused) or a plain timer (keeps
// it moving if frames pause, e.g. a hidden tab).
function wait(ms) {
  return new Promise((resolve) => {
    const start = performance.now();
    let frame = 0;
    let timer = 0;
    const done = () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      resolve();
    };
    const tick = () => {
      if (performance.now() - start >= ms) done();
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    timer = setTimeout(done, ms);
  });
}

const visibleColor = (c) => c && c !== "transparent" && !/rgba\([^)]*,\s*0\)$/.test(c);
// Does this element draw a box of its own (a button, chip, badge…)?
function drawsBox(cs) {
  return visibleColor(cs.backgroundColor)
    || cs.backgroundImage !== "none"
    || cs.boxShadow !== "none"
    || (parseFloat(cs.borderTopWidth) > 0 && visibleColor(cs.borderTopColor));
}

// Elements on screen that hold words directly, with how to fade each one.
function visibleTextElements() {
  const seen = new Set();
  const list = [];
  const vh = window.innerHeight;
  for (const area of document.querySelectorAll("[data-lang-fade]")) {
    const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || seen.has(el) || el.closest("[data-lang-switch]")) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      if (!(r.width && r.height && r.bottom > 0 && r.top < vh)) continue;
      const cs = getComputedStyle(el);
      const prop = drawsBox(cs) ? "color" : "opacity";
      list.push({ el, top: r.top, prop, now: cs[prop] });
    }
  }
  return list;
}

const delayFor = (top) => Math.min(Math.max(Math.floor(top / ROW), 0) * STEP, MAX_DELAY);
const hidden = (prop) => (prop === "opacity" ? "0" : "transparent");

// One switch for the whole page, shared by every LanguageSwitcher on it.
const state = { phase: "idle", target: null, outgoing: [], incoming: [] };

export const isSwitchingLanguage = () => state.phase !== "idle";

export function requestLanguage(lang, apply) {
  state.target = lang;
  // Every switch on the page (header, phone header…) shows the latest choice.
  window.dispatchEvent(new CustomEvent("cosmeo:language-target", { detail: lang }));
  if (typeof document === "undefined" || reducedMotion() || !Element.prototype.animate) {
    apply(lang);
    return;
  }
  // Still fading out: the swap below will simply use the newest target.
  if (state.phase === "out") return;
  run(apply);
}

async function run(apply) {
  state.phase = "out";

  // 1. Fade the words out, each from where it is now (a word may still be
  //    fading in from the previous tap), top rows first.
  //    The previous run's fades are read first, then replaced by ours.
  const words = visibleTextElements();
  state.outgoing.forEach((a) => a.cancel());
  state.incoming.forEach((a) => a.cancel());
  state.incoming = [];
  state.outgoing = words.map(({ el, top, prop, now }) =>
    el.animate([{ [prop]: now }, { [prop]: hidden(prop) }], {
      duration: OUT_MS, delay: delayFor(top), easing: EASE_OUT, fill: "forwards",
    }));

  // 2. After the fade-out (frame clock or timer, see wait): switch to the
  //    newest target and give React a frame to draw it.
  await wait(SWAP_AT);
  const lang = state.target;
  state.phase = "in";
  await apply(lang);
  await wait(0);
  if (state.phase !== "in") return; // a newer tap already took over

  // 3. Same task: drop the faded state, read each word's own resting value,
  //    and bring the new words in to it, the last row landing with the bubble.
  state.outgoing.forEach((a) => a.cancel());
  state.outgoing = [];
  const fresh = visibleTextElements();
  state.incoming = fresh.map(({ el, top, prop, now }) =>
    el.animate([{ [prop]: hidden(prop) }, { [prop]: now }], {
      duration: IN_MS, delay: delayFor(top), easing: EASE_IN, fill: "backwards",
    }));
  state.phase = "idle";

  // A tap that arrived while the language was being applied: follow it.
  if (state.target !== lang) run(apply);
}
