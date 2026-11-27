import { useEffect, useRef } from "react";

// Closes a sheet or dialog when Escape is pressed, while `active` is true.
// (Radix dialogs in components/ui already do this themselves.)
export function useEscapeKey(active, onClose) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e) => { if (e.key === "Escape") close.current?.(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active]);
}
