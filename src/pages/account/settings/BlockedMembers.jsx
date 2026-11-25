// Settings → Blocked members: everyone you blocked, with an Unblock button.
// Blocked members can't message you (nor you them) and you don't see their
// listings; they are never told (worker/routes/blocks.js).
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Ban, Loader2 } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { api } from "@/lib/api";
import { useToast } from "@/hooks/useToast";

export function BlockedMembers() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [members, setMembers] = useState(null); // null while loading
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    api.blocks.list().then(setMembers).catch(() => setMembers([]));
  }, []);

  async function unblock(member) {
    if (busyId) return;
    setBusyId(member.id);
    try {
      await api.blocks.unblock(member.id);
      setMembers((list) => list.filter((m) => m.id !== member.id));
      toast({ title: t("unblock_done", { name: member.username }) });
    } catch (err) {
      toast({ title: t("err_generic"), description: err.message, variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  }

  // Nothing to show until someone is blocked (fewer things on the Settings page).
  if (!members || members.length === 0) return null;

  return (
    <div className="bg-card rounded-3xl card-shadow p-5 flex flex-col gap-3" data-testid="blocked-members">
      <div>
        <p className="text-sm font-bold text-foreground flex items-center gap-1.5">
          <Ban className="h-3.5 w-3.5 text-primary" />
          {t("blocked_title")}
        </p>
        <p className="text-xs text-muted-foreground font-medium mt-0.5">{t("blocked_hint")}</p>
      </div>
      {members === null ? (
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      ) : members.length === 0 ? (
        <p className="text-xs text-muted-foreground font-medium">{t("blocked_empty")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {members.map((m) => (
            <li key={m.id} className="flex items-center gap-3">
              <Avatar className="h-9 w-9 border border-border">
                <AvatarImage src={m.avatar_url} />
                <AvatarFallback className="bg-primary/10 text-primary text-xs font-black">{m.username.slice(0, 2).toUpperCase()}</AvatarFallback>
              </Avatar>
              <span className="flex-1 text-sm font-bold text-foreground truncate">@{m.username}</span>
              <button
                onClick={() => unblock(m)}
                disabled={busyId === m.id}
                className="h-8 px-3 rounded-xl bg-muted text-xs font-bold text-foreground hover:bg-muted/70 disabled:opacity-50"
              >
                {busyId === m.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t("unblock")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
