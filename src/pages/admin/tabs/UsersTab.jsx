// Admin dashboard → Users: search, verify, warn, suspend (with a reason and
// for how long) and unban accounts, give a waitlisted account full access;
// "maybe the same person" warnings from sign-up protection.

import { useState, useEffect } from "react";
import { Users, BadgeCheck, CheckCircle2, AlertTriangle, Ban, Search, KeyRound } from "lucide-react";
import { api } from "@/lib/api";
import VerifiedBadge from "@/components/VerifiedBadge";
import AccountTypeBadge from "@/components/AccountTypeBadge";
import { useConfirm, confirmBanUser, Avatar, ActionBtn, formatDate } from "@/pages/admin/adminUi";
import { A } from "@/pages/admin/adminText";

export function UsersTab({ toast }) {
  const [confirmEl, ask] = useConfirm();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState(null);
  // The suspension form under one member: reason + how long.
  const [banFor, setBanFor] = useState(null);
  const [banReason, setBanReason] = useState("");
  const [banDays, setBanDays] = useState("7");

  async function load() {
    setLoading(true);
    try {
      const rows = await api.admin.users(search ? { search } : {});
      setUsers(rows);
    } catch (err) {
      toast({ title: A("ჩატვირთვა ვერ მოხერხდა"), description: err.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: runs only when the listed values change
  }, [search]);

  async function toggleVerify(u) {
    setBusyId(u.id + "-verify");
    try {
      const res = await api.admin.verifyUser(u.id);
      setUsers(prev => prev.map(x => x.id === u.id ? { ...x, is_verified: res.user.is_verified } : x));
      toast({ title: res.user.is_verified ? A("@{username} ვერიფიცირებულია 💗", { username: u.username }) : A("@{username} ვერიფიკაცია მოხსნილია", { username: u.username }) });
    } catch (err) {
      toast({ title: A("შეცდომა"), description: err.message, variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  }

  async function act(u, action) {
    if (action === "ban" && !(await ask(confirmBanUser(u.username)))) return;
    setBusyId(u.id + "-" + action);
    try {
      let res;
      const ban = { reason: banReason.trim() || undefined, days: banDays === "forever" ? undefined : Number(banDays) };
      if (action === "warn") res = await api.admin.warnUser(u.id);
      else if (action === "ban") res = banDays === "forever" ? await api.admin.banUser(u.id, ban) : await api.admin.suspendUser(u.id, ban);
      else if (action === "unban") res = await api.admin.unbanUser(u.id);
      else if (action === "grant") res = await api.admin.grantAccess(u.id);
      if (action === "ban") { setBanFor(null); setBanReason(""); setBanDays("7"); }
      setUsers(prev => prev.map(x => x.id === u.id ? { ...x, ...res.user } : x));
      toast({ title: A("@{username} — მოქმედება შესრულებულია", { username: u.username }) });
    } catch (err) {
      toast({ title: A("შეცდომა"), description: err.message, variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {confirmEl}
      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder={A("მოძებნე მომხმარებელი სახელით ან ელ-ფოსტით…")}
          className="w-full h-11 pl-10 pr-4 rounded-2xl bg-card border border-border text-[13.5px] font-medium outline-none focus:ring-2 focus:ring-primary/25 transition-shadow"
        />
      </div>

      {loading ? (
        <div className="flex flex-col gap-3">
          {[1, 2, 3].map(i => <div key={i} className="h-20 bg-card rounded-2xl border border-border animate-pulse" />)}
        </div>
      ) : users.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Users size={36} className="text-muted-foreground/30 mb-3" />
          <p className="text-[14px] font-bold text-muted-foreground">{A("მომხმარებელი არ მოიძებნა")}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {users.map(u => (
            <div key={u.id} className="bg-card border border-border rounded-2xl p-4 flex items-center gap-4 flex-wrap transition-all hover:border-primary/30">
              <Avatar username={u.username} avatarUrl={u.avatar_url} size="h-11 w-11" />
              <div className="flex-1 min-w-[140px]">
                <p className="font-extrabold text-[14px] text-foreground flex items-center gap-1.5">
                  @{u.username}
                  {u.is_verified && <VerifiedBadge size={15} />}
                  <AccountTypeBadge type={u.account_type} />
                  {u.is_admin && <span className="text-[10px] font-bold bg-primary/10 text-primary px-1.5 py-0.5 rounded-full">ADMIN</span>}
                  {u.is_banned && <span className="text-[10px] font-bold bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400 px-1.5 py-0.5 rounded-full">{A("დაბლოკილი")}</span>}
                </p>
                <p className="text-[11.5px] text-muted-foreground font-medium mt-0.5">
                  {u.email} · {A("{n} განცხადება", { n: u.listings_count })} · {A("{n} გაფრთხილება", { n: u.warning_count })}
                </p>
                {u.is_banned && (u.ban_reason || u.banned_until) && (
                  <p className="text-[11.5px] font-medium text-red-600 dark:text-red-400 mt-0.5">
                    {u.ban_reason ? A("მიზეზი: {reason}", { reason: u.ban_reason }) : ""}{u.ban_reason && u.banned_until ? " · " : ""}
                    {u.banned_until ? A("{date}-მდე", { date: formatDate(u.banned_until) }) : ""}
                  </p>
                )}
                {u.access_status === "WAITLIST" && <p className="text-[11.5px] font-bold text-info-ink mt-0.5">{A("მოლოდინის სიაშია (სრული წვდომა არ აქვს)")}</p>}
                <LinkedAccounts links={u.linked_accounts} />
                {banFor === u.id && (
                  <div className="mt-2 flex flex-wrap items-center gap-2" data-testid={`ban-form-${u.id}`}>
                    <input
                      value={banReason}
                      onChange={(e) => setBanReason(e.target.value)}
                      maxLength={300}
                      placeholder={A("მიზეზი (წევრი დაინახავს)")}
                      className="h-8 min-w-[180px] flex-1 rounded-xl border border-border bg-card px-2.5 text-[12px] font-medium text-foreground"
                    />
                    <select value={banDays} onChange={(e) => setBanDays(e.target.value)} className="h-8 rounded-xl border border-border bg-card px-2 text-[12px] font-bold text-foreground">
                      <option value="1">{A("{n} დღე", { n: 1 })}</option>
                      <option value="7">{A("{n} დღე", { n: 7 })}</option>
                      <option value="30">{A("{n} დღე", { n: 30 })}</option>
                      <option value="forever">{A("სანამ არ მოვხსნი")}</option>
                    </select>
                    <ActionBtn icon={<Ban size={14} />} label={A("დაბლოკვა")} color="bg-red-500 hover:bg-red-600 text-white" busy={busyId === u.id + "-ban"} onClick={() => act(u, "ban")} testId={`button-confirm-ban-${u.id}`} />
                    <button type="button" onClick={() => setBanFor(null)} className="text-[12px] font-bold text-muted-foreground hover:text-foreground">{A("გაუქმება")}</button>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                {u.access_status === "WAITLIST" && (
                  <ActionBtn
                    icon={<KeyRound size={14} />}
                    label={A("წვდომის მიცემა")}
                    color="bg-info-soft hover:bg-info text-info-ink border border-info"
                    busy={busyId === u.id + "-grant"}
                    onClick={() => act(u, "grant")}
                    testId={`button-grant-${u.id}`}
                  />
                )}
                <ActionBtn
                  icon={<BadgeCheck size={14} />}
                  label={u.is_verified ? A("მოხსნა") : A("ვერიფიკაცია")}
                  color={u.is_verified ? "bg-blush hover:bg-blush text-on-pastel" : "bg-blush-soft hover:bg-blush text-blush-ink border border-blush dark:bg-blush/30 dark:hover:bg-blush/50 dark:text-blush-ink dark:border-blush"}
                  busy={busyId === u.id + "-verify"}
                  onClick={() => toggleVerify(u)}
                  testId={`button-verify-${u.id}`}
                />
                <ActionBtn
                  icon={<AlertTriangle size={14} />}
                  label={A("გაფრთხილება")}
                  color="bg-amber-100 hover:bg-amber-200 text-amber-700 border border-amber-300 dark:bg-amber-900/30 dark:hover:bg-amber-900/50 dark:text-amber-400 dark:border-amber-800"
                  busy={busyId === u.id + "-warn"}
                  onClick={() => act(u, "warn")}
                  testId={`button-warn-user-${u.id}`}
                />
                {!u.is_banned ? (
                  <ActionBtn
                    icon={<Ban size={14} />}
                    label={A("დაბლოკვა")}
                    color="bg-red-100 hover:bg-red-200 text-red-700 border border-red-300 dark:bg-red-900/30 dark:hover:bg-red-900/50 dark:text-red-400 dark:border-red-800"
                    busy={false}
                    onClick={() => { setBanFor(banFor === u.id ? null : u.id); setBanReason(""); setBanDays("7"); }}
                    testId={`button-ban-user-${u.id}`}
                  />
                ) : (
                  <ActionBtn
                    icon={<CheckCircle2 size={14} />}
                    label={A("განბლოკვა")}
                    color="bg-emerald-100 hover:bg-emerald-200 text-emerald-700 border border-emerald-300 dark:bg-emerald-900/30 dark:hover:bg-emerald-900/50 dark:text-emerald-400 dark:border-emerald-800"
                    busy={busyId === u.id + "-unban"}
                    onClick={() => act(u, "unban")}
                    testId={`button-unban-user-${u.id}`}
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// "Maybe the same person": other accounts used on the same device (strong
// sign) or the same internet connection around the same time (weak sign —
// shared Wi-Fi or mobile data can be a coincidence). Information only.
function LinkedAccounts({ links }) {
  if (!links?.length) return null;
  const names = (kind) => links.filter((l) => l.kind === kind).map((l) => "@" + l.username).join(", ");
  const device = names("device");
  const network = names("network");
  return (
    <div className="mt-1 space-y-0.5" data-testid="linked-accounts">
      {device && <p className="text-[11.5px] font-bold text-amber-700 dark:text-amber-400">⚠ {A("იგივე მოწყობილობა")}: {device}</p>}
      {network && <p className="text-[11px] font-medium text-muted-foreground">{A("იგივე ინტერნეტი")}: {network} ({A("შეიძლება დამთხვევა იყოს")})</p>}
    </div>
  );
}
