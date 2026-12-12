import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

const SLIDE = { type: "spring", damping: 30, stiffness: 300 };

/**
 * The one bottom sheet of the site: catalog filters, quick chat, reviews.
 * Use it inside <AnimatePresence> with a key, so it slides out when closed.
 *
 * It is drawn straight into <body>. Inside the page it sat in the page's
 * own layer, under the phone tab bar, which covered its bottom buttons (C1).
 * Its layer (90) is above the tab bar (50) and the desktop header (80), and
 * below confirm dialogs (100) and toasts (200).
 *
 * One width rule everywhere (C9): phone width on phones, a little wider on
 * computers. `className` adds to the panel (e.g. "flex flex-col"),
 * `handleClassName` to the drag handle row.
 */
export default function BottomSheet({ onClose, label, className, style, handleClassName, children }) {
  return createPortal(
    <>
      <motion.div
        key="sheet-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-0 z-[90] bg-black/40 backdrop-blur-sm"
      />
      <motion.div
        key="sheet-panel"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={SLIDE}
        className={cn(
          "fixed bottom-0 left-0 right-0 z-[90] mx-auto w-full max-w-[430px] md:max-w-lg rounded-t-[2rem] bg-card shadow-2xl",
          className,
        )}
        style={style}
      >
        <div className={cn("flex justify-center pt-3 pb-1", handleClassName)}>
          <div className="w-10 h-1.5 rounded-full bg-muted-foreground/20" />
        </div>
        {children}
      </motion.div>
    </>,
    document.body,
  );
}
