import { createContext, useContext, useEffect, useRef, useState } from "react";

const STORAGE_KEY = "kosmeo_theme";
// "new" (lavender / light blue / light pink, since 25 Nov 2026) or "classic"
// (the original violet → pink). Saved on this device, like light/dark.
const LOOK_KEY = "kosmeo_look";
const ThemeContext = createContext(null);

// If the visitor has an explicit saved preference, use it. Otherwise fall
// back to the OS/browser color-scheme preference. The inline script in
// index.html applies the classes before first paint (using the same rules) so
// there's no flash of the wrong theme; this just keeps React state in sync
// with whatever ended up on <html>.
function getInitialTheme() {
  if (typeof window === "undefined") return "dark";
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === "light" || stored === "dark") return stored;
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  return prefersDark === false ? "light" : "dark";
}

function getInitialLook() {
  if (typeof window === "undefined") return "new";
  try {
    return localStorage.getItem(LOOK_KEY) === "classic" ? "classic" : "new";
  } catch {
    return "new";
  }
}

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(getInitialTheme);
  const [look, setLook] = useState(getInitialLook);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem(STORAGE_KEY, theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.classList.toggle("theme-classic", look === "classic");
    try {
      if (look === "classic") localStorage.setItem(LOOK_KEY, "classic");
      else localStorage.removeItem(LOOK_KEY);
    } catch {
      // Private mode etc.: the choice just isn't remembered.
    }
  }, [look]);

  // Colours glide for a moment around a switch (html.colors-gliding in
  // src/styles/motion.css) instead of snapping; the class comes off right
  // after so normal hovers stay instant.
  const glideTimer = useRef(0);
  const glideColors = () => {
    const root = document.documentElement;
    root.classList.add("colors-gliding");
    clearTimeout(glideTimer.current);
    glideTimer.current = setTimeout(() => root.classList.remove("colors-gliding"), 360);
  };
  useEffect(() => () => clearTimeout(glideTimer.current), []);

  const toggleTheme = () => {
    glideColors();
    setTheme((t) => (t === "dark" ? "light" : "dark"));
  };

  const changeLook = (next) => {
    glideColors();
    setLook(next);
  };

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme, look, setLook: changeLook }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within a ThemeProvider");
  return ctx;
}
