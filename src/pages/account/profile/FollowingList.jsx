// Profile → "Following": the members you follow (you hear about their new
// listings), each opening their page. Unfollow there.
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { Users } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { api } from "@/lib/api";

export function FollowingList() {
  const { t } = useTranslation();
  const [rows, setRows] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api.follows.list().then((r) => { if (!cancelled) setRows(r || []); }).catch(() => { if (!cancelled) setRows([]); });
    return () => { cancelled = true; };
  }, []);

  return (
    <section className="rounded-3xl bg-card card-shadow p-5" data-testid="profile-following">
      <h2 className="type-heading text-foreground flex items-center gap-2">
        <Users className="h-5 w-5 text-primary" aria-hidden="true" />
        {t("profile_following")}{rows?.length ? ` · ${rows.length}` : ""}
      </h2>
      {rows === null ? (
        <div className="mt-3 h-10 rounded-2xl bg-muted animate-pulse" />
      ) : rows.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{t("profile_following_empty")}</p>
      ) : (
        <ul className="mt-3 flex flex-wrap gap-2">
          {rows.map((u) => (
            <li key={u.id}>
              <Link href={`/u/${encodeURIComponent(u.username)}`} className="flex items-center gap-2 rounded-full bg-muted px-2 py-1.5 pr-3 text-sm font-bold text-foreground hover:bg-muted/70">
                <Avatar className="h-7 w-7">
                  <AvatarImage src={u.avatar_url || undefined} alt="" />
                  <AvatarFallback className="bg-primary/10 text-primary text-[11px] font-black">{u.username.slice(0, 2).toUpperCase()}</AvatarFallback>
                </Avatar>
                @{u.username}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
