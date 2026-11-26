// Catches any error while a page is shown, so a mistake never leaves a blank
// white screen. Shows a friendly "Something went wrong" with Reload and Home.
//
// After a new version is deployed, people who still have the old version open
// can't load the page files that changed ("Failed to fetch dynamically
// imported module"). Then the page simply reloads once, which fetches the new
// version — at most once a minute, so it can never loop.
import { Component } from "react";
import i18n from "@/i18n";

const RELOAD_KEY = "cosmeo_chunk_reload_at";

function isChunkLoadError(error) {
  const msg = String(error?.message || error || "");
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Loading chunk \d+ failed/i.test(msg);
}

function reloadedRecently() {
  try { return Date.now() - Number(sessionStorage.getItem(RELOAD_KEY) || 0) < 60_000; } catch { return true; }
}

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    if (isChunkLoadError(error) && !reloadedRecently()) {
      try { sessionStorage.setItem(RELOAD_KEY, String(Date.now())); } catch { /* ignore */ }
      window.location.reload();
      return;
    }
    console.error("[app] page error:", error?.message || String(error));
  }

  componentDidUpdate(prevProps) {
    // Moving to another page clears the error.
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    const t = (key) => i18n.t(key);
    return (
      <div role="alert" className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-lg font-black text-foreground">{t("err_page_title")}</p>
        <p className="max-w-sm text-sm font-medium text-muted-foreground">{t("err_page_body")}</p>
        <div className="mt-2 flex gap-3">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-2xl btn-lavender px-5 py-2.5 text-sm font-bold"
          >
            {t("err_page_reload")}
          </button>
          <a href="/home" className="rounded-2xl bg-primary/10 px-5 py-2.5 text-sm font-bold text-primary hover:bg-primary/20">
            {t("nf_home")}
          </a>
        </div>
      </div>
    );
  }
}
