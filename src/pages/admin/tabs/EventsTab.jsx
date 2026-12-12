// Admin dashboard → Events: add, edit and delete conventions, meetups and
// photoshoots (name, dates, place, short description, cover photo).
import { useState, useEffect, useRef } from "react";
import { CalendarDays, Plus, Pencil, Trash2, ImagePlus, MapPin, Loader2, X } from "lucide-react";
import { api } from "@/lib/api";
import { prepareImageFile, encodeCover, IMAGE_ACCEPT, MAX_AVATAR_BYTES } from "@/lib/imageUtils";
import { formatEventDates, EVENT_KINDS } from "@/lib/events";
import { useConfirm, ActionBtn } from "@/pages/admin/adminUi";
import { A } from "@/pages/admin/adminText";

const KIND_LABELS = { convention: "ფესტივალი", meetup: "შეხვედრა", photoshoot: "ფოტოსესია" };
const EMPTY = { title: "", kind: "convention", starts_on: "", ends_on: "", place: "", description: "" };

const field = "w-full h-11 rounded-xl bg-muted border-none px-3.5 text-[14px] font-semibold text-foreground outline-none focus:ring-2 focus:ring-primary/30";
const label = "text-[12px] font-bold text-muted-foreground mb-1 block";

function EventForm({ initial, onSaved, onCancel, toast }) {
  const [form, setForm] = useState(initial ? { ...EMPTY, ...initial, ends_on: initial.ends_on || "" } : EMPTY);
  const [cover, setCover] = useState(null); // a chosen file, uploaded on save
  const [preview, setPreview] = useState(initial?.cover_url || null);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => () => { if (preview?.startsWith("blob:")) URL.revokeObjectURL(preview); }, [preview]);

  function pick(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setCover(file);
    setPreview(URL.createObjectURL(file));
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const body = { ...form, ends_on: form.ends_on || null };
      const saved = initial?.id ? await api.admin.events.update(initial.id, body) : await api.admin.events.create(body);
      if (cover) {
        const prepared = await prepareImageFile(cover, { maxBytes: MAX_AVATAR_BYTES });
        const { cover_url } = await api.admin.events.cover(saved.id, await encodeCover(prepared));
        saved.cover_url = cover_url;
      }
      toast({ title: initial?.id ? A("ივენთი შენახულია") : A("ივენთი დაემატა 🎉") });
      onSaved(saved);
    } catch (err) {
      toast({ title: A("ვერ შეინახა"), description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="bg-card border border-border rounded-2xl p-4 flex flex-col gap-3" data-testid="event-form">
      <div className="flex items-center justify-between">
        <p className="font-black text-[15px] text-foreground">{initial?.id ? A("ივენთის რედაქტირება") : A("ახალი ივენთი")}</p>
        <button type="button" onClick={onCancel} aria-label={A("დახურვა")} className="h-8 w-8 rounded-xl bg-muted flex items-center justify-center">
          <X size={14} className="text-muted-foreground" />
        </button>
      </div>

      {/* Cover photo */}
      <button type="button" onClick={() => inputRef.current?.click()}
        className="relative h-32 rounded-xl overflow-hidden bg-muted flex items-center justify-center text-muted-foreground"
        data-testid="event-cover-pick">
        {preview ? <img src={preview} alt="" className="absolute inset-0 h-full w-full object-cover" /> : null}
        <span className="relative flex items-center gap-1.5 rounded-xl bg-card/90 px-3 py-1.5 text-[12.5px] font-bold text-foreground">
          <ImagePlus size={14} /> {preview ? A("ფოტოს შეცვლა") : A("ფოტოს დამატება")}
        </span>
      </button>
      <input ref={inputRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={pick} />

      <div>
        <label className={label} htmlFor="ev-title">{A("სახელი")}</label>
        <input id="ev-title" className={field} value={form.title} onChange={set("title")} maxLength={100} required placeholder={A("მაგ. Tbilisi Comic Con")} data-testid="event-title" />
      </div>
      <div>
        <span className={label}>{A("ტიპი")}</span>
        <div className="flex gap-2">
          {EVENT_KINDS.map((k) => (
            <button key={k} type="button" onClick={() => setForm((f) => ({ ...f, kind: k }))} aria-pressed={form.kind === k}
              className={`flex-1 h-10 rounded-xl text-[12.5px] font-bold transition-colors ${form.kind === k ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
              {A(KIND_LABELS[k])}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="ev-start">{A("დაწყება")}</label>
          <input id="ev-start" type="date" className={field} value={form.starts_on} onChange={set("starts_on")} required data-testid="event-starts" />
        </div>
        <div>
          <label className={label} htmlFor="ev-end">{A("დასრულება")} <span className="font-medium">{A("(თუ რამდენიმე დღეა)")}</span></label>
          <input id="ev-end" type="date" className={field} value={form.ends_on} min={form.starts_on || undefined} onChange={set("ends_on")} data-testid="event-ends" />
        </div>
      </div>
      <div>
        <label className={label} htmlFor="ev-place">{A("ადგილი")}</label>
        <input id="ev-place" className={field} value={form.place} onChange={set("place")} maxLength={150} required placeholder={A("მაგ. ექსპო ჯორჯია, თბილისი")} data-testid="event-place" />
      </div>
      <div>
        <label className={label} htmlFor="ev-desc">{A("მოკლე აღწერა")}</label>
        <textarea id="ev-desc" className={`${field} h-24 py-2.5 resize-none`} value={form.description} onChange={set("description")} maxLength={1000} data-testid="event-description" />
      </div>
      <button type="submit" disabled={saving}
        className="h-12 rounded-xl btn-lavender font-black text-[14px] flex items-center justify-center gap-2 disabled:opacity-60"
        data-testid="event-save">
        {saving && <Loader2 size={16} className="animate-spin" />} {A("შენახვა")}
      </button>
    </form>
  );
}

export function EventsTab({ toast }) {
  const [confirmEl, ask] = useConfirm();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null); // null | {} (new) | event
  const [busyId, setBusyId] = useState(null);

  async function load() {
    setLoading(true);
    try {
      setEvents(await api.admin.events.list());
    } catch (err) {
      toast({ title: A("ჩატვირთვა ვერ მოხერხდა"), description: err.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- load once
  useEffect(() => { load(); }, []);

  async function remove(ev) {
    const ok = await ask({
      title: A("ივენთის წაშლა?"),
      description: A("\"{title}\" წაიშლება. მასზე მონიშნული განცხადებები დარჩება, უბრალოდ ივენთის გარეშე.", { title: ev.title }),
      confirmLabel: A("წაშლა"),
    });
    if (!ok) return;
    setBusyId(ev.id);
    try {
      await api.admin.events.remove(ev.id);
      setEvents((list) => list.filter((e) => e.id !== ev.id));
      toast({ title: A("ივენთი წაიშალა") });
    } catch (err) {
      toast({ title: A("შეცდომა"), description: err.message, variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {confirmEl}
      {editing ? (
        <EventForm
          initial={editing.id ? editing : null}
          toast={toast}
          onCancel={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      ) : (
        <button type="button" onClick={() => setEditing({})}
          className="self-start flex items-center gap-1.5 px-4 h-10 rounded-xl btn-lavender text-[13px] font-black"
          data-testid="event-add">
          <Plus size={15} /> {A("ახალი ივენთი")}
        </button>
      )}

      {loading ? (
        <div className="flex flex-col gap-3">
          {[1, 2].map((i) => <div key={i} className="h-20 bg-card rounded-2xl border border-border animate-pulse" />)}
        </div>
      ) : events.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <CalendarDays size={36} className="text-muted-foreground/40 mb-3" />
          <p className="text-[14px] font-bold text-muted-foreground">{A("ივენთები ჯერ არ არის")}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {events.map((ev) => (
            <div key={ev.id} className="bg-card border border-border rounded-2xl p-3 flex items-center gap-3" data-testid={`admin-event-${ev.id}`}>
              <div className="h-14 w-20 rounded-xl bg-muted overflow-hidden shrink-0">
                {ev.cover_url && <img src={ev.cover_url} alt="" className="h-full w-full object-cover" />}
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-extrabold text-[14px] text-foreground truncate">{ev.title}</p>
                <p className="text-[12px] text-muted-foreground font-medium truncate">
                  {formatEventDates(ev.starts_on, ev.ends_on)} · {A(KIND_LABELS[ev.kind])}
                </p>
                <p className="text-[12px] text-muted-foreground font-medium truncate flex items-center gap-1">
                  <MapPin size={11} /> {ev.place} · {A("{n} განცხ.", { n: ev.listing_count })}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <ActionBtn icon={<Pencil size={14} />} label={A("შეცვლა")} color="bg-primary/10 hover:bg-primary/20 text-primary"
                  onClick={() => setEditing(ev)} testId={`event-edit-${ev.id}`} />
                <ActionBtn icon={<Trash2 size={14} />} label={A("წაშლა")}
                  color="bg-red-100 hover:bg-red-200 text-red-700 border border-red-300 dark:bg-red-900/30 dark:hover:bg-red-900/50 dark:text-red-300 dark:border-red-800"
                  busy={busyId === ev.id} onClick={() => remove(ev)} testId={`event-delete-${ev.id}`} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
