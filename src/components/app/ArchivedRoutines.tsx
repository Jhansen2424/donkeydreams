"use client";

// Seasonal & archived routines (client 11/20: "archive tasks from a season,
// i.e. spray flies, that we can then activate the next fly season"). Lists
// every routine that's switched off, including ones stopped before this
// existed, with Bring back, a return date, and Delete for good.

import { useCallback, useEffect, useState } from "react";
import { Archive, ChevronDown, ChevronRight, RotateCcw, Trash2, CalendarClock, Loader2 } from "lucide-react";
import { useSchedule, localToday } from "@/lib/schedule-context";
import { useToast } from "@/lib/toast-context";
import { formatDate } from "@/lib/format-date";

interface Template {
  id: string;
  task: string;
  block: string;
  active: boolean;
  archivedAt: string | null;
  resumeOn: string | null;
  repeatDays: number[];
  animalSpecific: string | null;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const repeatLabel = (d: number[]) =>
  d.length === 0 || d.length === 7 ? "Every day" : [...d].sort().map((i) => DAYS[i]).join(", ");

export default function ArchivedRoutines() {
  const { restoreRoutine, refresh: refreshSchedule } = useSchedule();
  const { toastSuccess, toastError } = useToast();
  const [items, setItems] = useState<Template[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [editingDate, setEditingDate] = useState<string | null>(null);
  const [dateDraft, setDateDraft] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/tasks/templates", { cache: "no-store" });
      if (!res.ok) return;
      const body = (await res.json()) as { templates: Template[] };
      setItems(body.templates.filter((t) => !t.active));
    } catch {
      // Section just stays as it was.
    }
  }, []);

  useEffect(() => {
    void load();
    const onChange = () => void load();
    window.addEventListener("dd:routines-changed", onChange);
    return () => window.removeEventListener("dd:routines-changed", onChange);
  }, [load]);

  // Coming back soonest first, then most recently archived, then older stops.
  const sorted = [...(items ?? [])].sort((a, b) => {
    if (!!a.resumeOn !== !!b.resumeOn) return a.resumeOn ? -1 : 1;
    if (a.resumeOn && b.resumeOn) return a.resumeOn.localeCompare(b.resumeOn);
    if (!!a.archivedAt !== !!b.archivedAt) return a.archivedAt ? -1 : 1;
    if (a.archivedAt && b.archivedAt) return b.archivedAt.localeCompare(a.archivedAt);
    return a.task.localeCompare(b.task);
  });

  const bringBack = async (t: Template) => {
    setBusy(t.id);
    const ok = await restoreRoutine(t.id);
    setBusy(null);
    if (ok) {
      toastSuccess(`"${t.task}" is back on the daily routine.`);
      void load();
    } else toastError("Couldn't bring it back. Try again.");
  };

  const saveDate = async (t: Template, date: string) => {
    setBusy(t.id);
    try {
      const res = await fetch("/api/tasks/templates", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: t.id, resumeOn: date || null }),
      });
      if (!res.ok) throw new Error();
      toastSuccess(date ? `"${t.task}" comes back on ${formatDate(date)}.` : `Return date removed for "${t.task}".`);
      setEditingDate(null);
      void load();
    } catch {
      toastError("Couldn't save the date. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const deleteForGood = async (t: Template) => {
    if (!window.confirm(`Delete "${t.task}" for good? It won't be listed here anymore.`)) return;
    setBusy(t.id);
    try {
      const res = await fetch(`/api/tasks/templates?id=${encodeURIComponent(t.id)}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      toastSuccess(`"${t.task}" deleted.`);
      void load();
      void refreshSchedule();
    } catch {
      toastError("Couldn't delete it. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const count = items?.length ?? 0;

  return (
    <section className="bg-white rounded-xl border border-card-border print:hidden">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) void load();
        }}
        className="w-full flex items-center gap-2 px-4 py-3 text-left"
      >
        <Archive className="w-4 h-4 text-sidebar shrink-0" />
        <span className="font-bold text-charcoal text-sm">Seasonal &amp; archived routines</span>
        <span className="text-xs text-warm-gray">{items === null ? "" : `${count}`}</span>
        <span className="ml-auto text-warm-gray">
          {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </span>
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-2">
          <p className="text-xs text-warm-gray">
            Routines put away for now, like fly spraying in winter. To archive one, open a repeating task and
            tap &ldquo;Archive for the season&rdquo;, or select several and tap Archive.
          </p>
          {items === null && <p className="text-sm text-warm-gray/60 py-2">Loading…</p>}
          {items !== null && count === 0 && (
            <p className="text-sm text-warm-gray/60 py-2">Nothing archived right now.</p>
          )}
          <ul className="space-y-1.5">
            {sorted.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 p-2.5 rounded-lg border border-card-border bg-cream/30">
                <div className="flex-1 min-w-[12rem]">
                  <p className="text-sm font-medium text-charcoal">{t.task}</p>
                  <p className="text-[11px] text-warm-gray">
                    {t.block} · {repeatLabel(t.repeatDays)}
                    {" · "}
                    {t.resumeOn ? (
                      <span className="font-semibold text-sky-dark">Comes back {formatDate(t.resumeOn)}</span>
                    ) : t.archivedAt ? (
                      `Archived ${formatDate(new Date(t.archivedAt))}`
                    ) : (
                      "Stopped earlier"
                    )}
                  </p>
                  {editingDate === t.id && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <input
                        type="date"
                        value={dateDraft}
                        min={localToday()}
                        onChange={(e) => setDateDraft(e.target.value)}
                        className="px-2 py-1 text-sm border border-card-border rounded-md text-charcoal bg-white focus:outline-none focus:ring-2 focus:ring-sand/50"
                      />
                      <button
                        type="button"
                        disabled={busy === t.id}
                        onClick={() => void saveDate(t, dateDraft)}
                        className="px-2.5 py-1 text-xs font-semibold text-white bg-sidebar rounded-md disabled:opacity-50"
                      >
                        Save
                      </button>
                      {t.resumeOn && (
                        <button
                          type="button"
                          disabled={busy === t.id}
                          onClick={() => void saveDate(t, "")}
                          className="px-2.5 py-1 text-xs text-warm-gray hover:text-red-600"
                        >
                          Remove date
                        </button>
                      )}
                      <button type="button" onClick={() => setEditingDate(null)} className="px-2 py-1 text-xs text-warm-gray">
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy === t.id}
                    onClick={() => void bringBack(t)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {busy === t.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                    Bring back
                  </button>
                  <button
                    type="button"
                    title="Set the date it comes back on its own"
                    onClick={() => {
                      setEditingDate(t.id);
                      setDateDraft(t.resumeOn ?? "");
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-charcoal border border-card-border bg-white rounded-lg hover:bg-cream"
                  >
                    <CalendarClock className="w-3.5 h-3.5" />
                    Return date
                  </button>
                  <button
                    type="button"
                    title="Delete for good"
                    disabled={busy === t.id}
                    onClick={() => void deleteForGood(t)}
                    className="p-1.5 text-warm-gray/60 hover:text-red-600 rounded-md hover:bg-red-50 disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
