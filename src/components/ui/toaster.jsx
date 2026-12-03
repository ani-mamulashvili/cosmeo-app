import { useToast } from "@/hooks/useToast";
import { cn } from "@/lib/utils";

export function Toaster() {
  const { toasts, dismiss } = useToast();

  return (
    // Phones: 1rem from both edges (w-full + right-4 alone pushed the card
    // 1rem past the left edge of the screen). Wider screens: bottom right.
    <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:w-full z-[200] flex flex-col gap-2 max-w-sm" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          onClick={() => dismiss(t.id)}
          className={cn(
            "cursor-pointer rounded-lg border p-4 shadow-lg transition-all",
            t.variant === "destructive"
              ? "bg-destructive text-destructive-foreground border-destructive"
              : "bg-card text-card-foreground border-border"
          )}
        >
          {t.title && <p className="font-semibold text-sm">{t.title}</p>}
          {t.description && <p className="text-sm opacity-90">{t.description}</p>}
        </div>
      ))}
    </div>
  );
}
