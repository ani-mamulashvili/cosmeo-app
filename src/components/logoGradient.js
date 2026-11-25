// Stops of the logo gradient as CSS variables (colours in index.css --logo-*,
// positions from src/lib/brand.js LOGO_STOPS).
import { LOGO_STOPS } from "@/lib/brand";

const VARS = ["var(--logo-a)", "var(--logo-a)", "var(--logo-b)", "var(--logo-m)", "var(--logo-c)"];
export const LOGO_STOP_VARS = LOGO_STOPS.map((o, i) => [`${o * 100}%`, VARS[i]]);
