import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MotionConfig } from "framer-motion";
import "./index.css";
import "./styles/motion.css";
import "./i18n";
import App from "./App.jsx";
import { ThemeProvider } from "./context/ThemeContext.jsx";

// MotionConfig reducedMotion="user": every framer-motion animation on the site
// skips its movement for visitors whose device asks for reduced motion.
createRoot(document.getElementById("root")).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </MotionConfig>
  </StrictMode>
);
