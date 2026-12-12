import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";

// The red unread-messages count, the same in the phone tab bar and the
// desktop menu (C5). `className` places it (a corner on phones, beside the
// word on computers).
export default function UnreadBadge({ count, className }) {
  return (
    <AnimatePresence>
      {count > 0 && (
        <motion.span
          key="badge"
          data-testid="nav-unread"
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0, opacity: 0 }}
          transition={{ type: "spring", stiffness: 500, damping: 22 }}
          className={cn(
            "min-w-[16px] h-4 rounded-full bg-red-500 text-white text-[9px] font-black flex items-center justify-center px-1 shadow-[0_2px_8px_rgba(239,68,68,0.5)] leading-none",
            className,
          )}
        >
          {count > 99 ? "99+" : count}
        </motion.span>
      )}
    </AnimatePresence>
  );
}
