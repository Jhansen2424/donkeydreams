"use client";

import { useEffect, useState } from "react";
import { X, Trash2, Check, Loader2, Repeat, Copy, Archive } from "lucide-react";
import { animals } from "@/lib/animals";
import { volunteers } from "@/lib/volunteer-data";
import { categoryMeta, type TaskCategory, type ScheduleTask } from "@/lib/sanctuary-data";
import { useSchedule, localToday } from "@/lib/schedule-context";

const BLOCKS: Array<"AM" | "Mid" | "PM"> = ["AM", "Mid", "PM"];
// Selectable tags. "weight" is intentionally absent (weight lives in Weight
// Tracking, not the task list) but stays valid on tasks that already have it.
const TAG_OPTIONS: TaskCategory[] = [
  "routine",
  "feeding",
  "treatment",
  "special-needs",
  "hoof",
  "dental",
  "sponsor",
  "projects",
  "admin",
  "care",
  "ranch",
];

const activeMembers = volunteers.filter((v) => v.status === "active");
const sortedAnimals = [...animals].sort((a, b) => a.name.localeCompare(b.name));

export type TaskEditModalMode =
  | { kind: "add"; defaultBlock?: string }
  | { kind: "edit"; blockIdx: number; taskIdx: number; task: ScheduleTask; defaultBlock: string };

interface Props {
  open: boolean;
  onClose: () => void;
  mode: TaskEditModalMode;
}

function splitAssignees(s?: string): string[] {
  return s ? s.split(", ").filter(Boolean) : [];
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function TaskEditModal({ open, onClose, mode }: Props) {
  const { addTask, editTask, deleteTask, duplicateTask, archiveRoutines, currentDate } = useSchedule();

  // Form state
  const [text, setText] = useState("");
  const [block, setBlock] = useState<string>("AM");
  // Add mode: MULTIPLE time blocks can be selected (client request: "same
  // AM and PM treatment" should be one create, not two). One task is
  // created per selected block. Edit mode still moves the single task.
  const [blocks, setBlocks] = useState<string[]>(["AM"]);
  const [assignees, setAssignees] = useState<string[]>([]);
  const [animal, setAnimal] = useState("");
  const [note, setNote] = useState("");
  const [tags, setTags] = useState<TaskCategory[]>(["routine"]);
  const [date, setDate] = useState<string>(currentDate);
  // Recurrence: "once" = a normal one-day task; "daily" = every day;
  // "custom" = the weekdays selected in customDays; "sticky" = stays on
  // every day's list until checked off ("until done").
  const [repeat, setRepeat] = useState<"once" | "daily" | "custom" | "sticky">("once");
  const [customDays, setCustomDays] = useState<number[]>([]);
  // Editing a repeating task: apply changes to the whole series (default —
  // what people expect from "the routine") or just the day being viewed.
  const [applyScope, setApplyScope] = useState<"series" | "day">("series");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // "Archive for the season" panel (client 11/20)
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveReturn, setArchiveReturn] = useState("");
  // Edit mode, repeating task: the template's ACTUAL schedule, fetched on
  // open so the banner can say "Repeats: Mon & Fri" instead of leaving the
  // scope toggle's "Every day" label to be misread as the schedule. null =
  // still loading / not repeating. Editable via the weekday picker.
  const [templateRepeat, setTemplateRepeat] = useState<number[] | null>(null);
  const [repeatDirty, setRepeatDirty] = useState(false);
  const [showRepeatEditor, setShowRepeatEditor] = useState(false);

  // Edit mode on a repeating task: pull the template's schedule so we can
  // show and edit the real repeat days.
  useEffect(() => {
    if (!open || mode.kind !== "edit" || !mode.task.templateId) {
      setTemplateRepeat(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/tasks/templates", { cache: "no-store" });
        if (!res.ok) return;
        const body = (await res.json()) as {
          templates: { id: string; repeatDays: number[] }[];
        };
        const tpl = body.templates.find((t) => t.id === mode.task.templateId);
        if (!cancelled && tpl) setTemplateRepeat(tpl.repeatDays);
      } catch {
        // Banner just shows "Repeating task" without the day detail.
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode]);

  // Reset form whenever the modal opens or mode changes
  useEffect(() => {
    if (!open) return;
    setConfirmDelete(false);
    setSaving(false);
    setRepeatDirty(false);
    setShowRepeatEditor(false);
    if (mode.kind === "add") {
      setText("");
      setBlock(mode.defaultBlock ?? "AM");
      setBlocks([mode.defaultBlock ?? "AM"]);
      setAssignees([]);
      setAnimal("");
      setNote("");
      setTags(["routine"]);
      // Default to the date the schedule is showing (local, not UTC), so
      // adding while viewing tomorrow schedules for tomorrow.
      setDate(currentDate);
      setRepeat("once");
      setCustomDays([]);
      setApplyScope("series");
    } else {
      setApplyScope("series");
      setText(mode.task.task);
      setAssignees(splitAssignees(mode.task.assignedTo));
      setAnimal(mode.task.animalSpecific ?? "");
      setNote(mode.task.note ?? "");
      setTags(
        mode.task.tags && mode.task.tags.length > 0
          ? mode.task.tags
          : [mode.task.category]
      );
      // Find the block name — the caller already has block context, but we
      // need to infer from the defaultBlock passed alongside `blockIdx`. We
      // accept the caller wrapping this component; for edit mode we read the
      // block from the schedule indirectly, so expose a `block` field too.
      // Simpler: pass block via a side channel — see TaskEditModalEdit below.
      setBlock(mode.defaultBlock ?? "AM");
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode]);

  if (!open) return null;

  // Unsaved-work guard: with edits in progress, a stray tap on the backdrop
  // is ignored and the X/Cancel ask before discarding (same protection as
  // the feed plan modal — long notes are too expensive to lose).
  const isDirty =
    mode.kind === "add"
      ? text.trim().length > 0 || note.trim().length > 0
      : text !== mode.task.task ||
        note !== (mode.task.note ?? "") ||
        animal !== (mode.task.animalSpecific ?? "") ||
        assignees.join(", ") !== (mode.task.assignedTo ?? "") ||
        block !== (mode.defaultBlock ?? "AM");
  const requestClose = () => {
    if (!isDirty || window.confirm("Discard your unsaved changes to this task?")) {
      onClose();
    }
  };

  const toggleAssignee = (name: string) => {
    setAssignees((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]
    );
  };

  const save = async () => {
    if (!text.trim() || saving) return;
    setSaving(true);
    try {
      const assignedTo = assignees.join(", ") || undefined;
      const chosenTags = tags.length > 0 ? tags : (["routine"] as TaskCategory[]);
      if (mode.kind === "add") {
        // One task per selected time block ("AM and PM sock change" = 2).
        const targetBlocks = blocks.length > 0 ? blocks : [block];
        for (const b of targetBlocks) {
          await addTask({
            task: text.trim(),
            blockName: b,
            assignedTo,
            animalSpecific: animal || undefined,
            note: note.trim() || undefined,
            category: chosenTags[0],
            tags: chosenTags,
            date,
            // "once" stays a one-day task; "sticky" stays until checked off;
            // otherwise create a recurring template ([] = every day, else
            // selected weekdays).
            sticky: repeat === "sticky" || undefined,
            repeatDays:
              repeat === "once" || repeat === "sticky"
                ? undefined
                : repeat === "daily"
                  ? []
                  : customDays,
          });
        }
      } else {
        await editTask(
          mode.blockIdx,
          mode.taskIdx,
          {
            task: text.trim(),
            assignedTo: assignedTo ?? "",
            animalSpecific: animal,
            note: note.trim(),
            blockName: block,
            tags: chosenTags,
            // Repeat-day changes ride along to the template (series scope).
            ...(repeatDirty && templateRepeat !== null && applyScope === "series"
              ? { repeatDays: templateRepeat }
              : {}),
          },
          { applyToSeries: applyScope === "series" }
        );
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (mode.kind !== "edit") return;
    setSaving(true);
    try {
      // Repeating task + "Every day" scope: also stop the template, so the
      // task doesn't rematerialize tomorrow ("I deleted it and it came
      // back"). "Only today" keeps the old skip-this-date behavior.
      await deleteTask(mode.blockIdx, mode.taskIdx, {
        entireSeries: Boolean(mode.task.templateId) && applyScope === "series",
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const title = mode.kind === "add" ? "Add task" : "Edit task";

  return (
    <div
      className="fixed inset-0 bg-black/40 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        if (!isDirty) onClose();
      }}
    >
      <div
        className="bg-white w-full sm:max-w-lg sm:rounded-2xl rounded-t-2xl overflow-hidden shadow-xl max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-sidebar px-5 py-4 flex items-center justify-between shrink-0">
          <h2 className="font-bold text-white text-lg">{title}</h2>
          <button onClick={requestClose} className="text-cream/60 hover:text-white p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* Task text */}
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wider text-warm-gray/60 mb-1 block">
              Task
            </label>
            <textarea
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="e.g. Trim Blossom's hooves"
              rows={2}
              className="w-full px-3 py-2 text-base border border-card-border rounded-lg text-charcoal placeholder:text-warm-gray/50 focus:outline-none focus:ring-2 focus:ring-sand/50 resize-none"
            />
          </div>

          {/* Repeat (add mode only) */}
          {mode.kind === "add" && (
            <div>
              <label className="text-[10px] font-semibold uppercase tracking-wider text-warm-gray/60 mb-1 block">
                Repeat
              </label>
              <div className="flex gap-1.5 flex-wrap">
                {([
                  ["once", "One day"],
                  ["daily", "Every day"],
                  ["custom", "Specific days"],
                  ["sticky", "Until done"],
                ] as const).map(([value, label]) => (
                  <button
                    key={value}
                    onClick={() => setRepeat(value)}
                    className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-colors ${
                      repeat === value ? "bg-sky text-white" : "bg-cream text-charcoal hover:bg-sand/30"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {repeat === "custom" && (
                <div className="flex gap-1 mt-2">
                  {WEEKDAYS.map((day, i) => {
                    const selected = customDays.includes(i);
                    return (
                      <button
                        key={day}
                        onClick={() =>
                          setCustomDays((prev) =>
                            prev.includes(i) ? prev.filter((d) => d !== i) : [...prev, i].sort()
                          )
                        }
                        className={`flex-1 py-1.5 rounded-md text-xs font-semibold border transition-colors ${
                          selected
                            ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                            : "bg-white text-warm-gray border-card-border hover:bg-cream"
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              )}
              {repeat === "sticky" ? (
                <p className="text-[11px] text-warm-gray/70 mt-1">
                  Stays on the list every day until someone checks it off.
                  Good for standing items like &ldquo;Create succession plan&rdquo;.
                </p>
              ) : repeat !== "once" ? (
                <p className="text-[11px] text-warm-gray/70 mt-1">
                  Appears on every matching day automatically until you stop it.
                  Checking it off only affects that day.
                </p>
              ) : null}
            </div>
          )}

          {/* Date (one-day add only — edit keeps its original date) */}
          {mode.kind === "add" && repeat === "once" && (
            <div>
              <label className="text-[10px] font-semibold uppercase tracking-wider text-warm-gray/60 mb-1 block">
                Date
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-card-border rounded-lg text-charcoal focus:outline-none focus:ring-2 focus:ring-sand/50"
              />
              <p className="text-[11px] text-warm-gray/70 mt-1">
                Schedule for today or a future date. Use the arrows on the
                Daily Routine to view other days.
              </p>
            </div>
          )}

          {/* Recurring-task controls (edit mode) */}
          {mode.kind === "edit" && mode.task.templateId && (
            <div className="p-3 rounded-lg bg-sky/5 border border-sky/20 space-y-2">
              {/* The ACTUAL schedule, so nobody misreads the scope toggle's
                  labels as the repeat days. */}
              <div className="flex flex-wrap items-center gap-2">
                <Repeat className="w-4 h-4 text-sky shrink-0" />
                <span className="text-xs font-semibold text-charcoal">
                  Repeats:{" "}
                  {templateRepeat === null
                    ? "…"
                    : templateRepeat.length === 0 || templateRepeat.length === 7
                      ? "Every day"
                      : [...templateRepeat].sort().map((d) => WEEKDAYS[d]).join(", ")}
                </span>
                <button
                  onClick={() => setShowRepeatEditor((v) => !v)}
                  className="text-xs font-semibold text-sky hover:underline"
                >
                  {showRepeatEditor ? "Done" : "Change days"}
                </button>
                <button
                  onClick={() => setArchiveOpen((v) => !v)}
                  disabled={saving}
                  className="ml-auto inline-flex items-center gap-1 px-3 py-1 bg-white border border-card-border text-charcoal text-xs font-semibold rounded-lg hover:bg-cream disabled:opacity-50"
                >
                  <Archive className="w-3.5 h-3.5" />
                  Archive for the season
                </button>
              </div>
              {archiveOpen && (
                <div className="p-3 rounded-lg bg-white border border-card-border space-y-2">
                  <p className="text-xs text-charcoal">
                    Takes this routine off the daily list (it&apos;s kept, with its notes and who it&apos;s for).
                    Bring it back any time from <b>Seasonal &amp; archived</b> at the bottom of the Daily Routine.
                  </p>
                  <label className="flex flex-wrap items-center gap-2 text-xs text-charcoal">
                    Bring it back on <span className="text-warm-gray/70">(optional)</span>
                    <input
                      type="date"
                      value={archiveReturn}
                      min={localToday()}
                      onChange={(e) => setArchiveReturn(e.target.value)}
                      className="px-2 py-1 text-sm border border-card-border rounded-md text-charcoal focus:outline-none focus:ring-2 focus:ring-sand/50"
                    />
                  </label>
                  <div className="flex justify-end gap-2">
                    <button
                      onClick={() => setArchiveOpen(false)}
                      className="px-3 py-1.5 text-xs font-medium text-charcoal bg-white border border-card-border rounded-lg hover:bg-cream"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={async () => {
                        if (!mode.task.templateId) return;
                        setSaving(true);
                        try {
                          const ok = await archiveRoutines([mode.task.templateId], archiveReturn || undefined);
                          if (ok) onClose();
                        } finally {
                          setSaving(false);
                        }
                      }}
                      disabled={saving}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-sidebar rounded-lg hover:bg-sidebar-light disabled:opacity-50"
                    >
                      {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Archive className="w-3.5 h-3.5" />}
                      Archive
                    </button>
                  </div>
                </div>
              )}
              {showRepeatEditor && templateRepeat !== null && (
                <div>
                  <div className="flex gap-1">
                    {WEEKDAYS.map((day, i) => {
                      const everyDay = templateRepeat.length === 0;
                      const selected = everyDay || templateRepeat.includes(i);
                      return (
                        <button
                          key={day}
                          onClick={() => {
                            // From "every day", a tap means "only NOT this
                            // day" — expand to all 7 first, then toggle.
                            const base = everyDay ? [0, 1, 2, 3, 4, 5, 6] : templateRepeat;
                            const next = base.includes(i)
                              ? base.filter((d) => d !== i)
                              : [...base, i].sort();
                            setTemplateRepeat(next.length === 7 ? [] : next);
                            setRepeatDirty(true);
                          }}
                          className={`flex-1 py-1.5 rounded-md text-xs font-semibold border transition-colors ${
                            selected
                              ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                              : "bg-white text-warm-gray border-card-border hover:bg-cream"
                          }`}
                        >
                          {day}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-warm-gray/70 mt-1">
                    Saved with the task — applies to every future day.
                  </p>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-charcoal">Changes &amp; deletes apply to:</span>
                <div className="flex gap-1">
                  {(
                    [
                      ["series", "The whole routine"],
                      ["day", "Only this day"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      onClick={() => setApplyScope(value)}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-full border transition-colors ${
                        applyScope === value
                          ? "bg-sky text-white border-sky"
                          : "bg-white text-warm-gray border-card-border hover:bg-cream"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Time block — add mode allows MULTIPLE (one task per block) */}
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wider text-warm-gray/60 mb-1 block">
              Time block{mode.kind === "add" ? "s" : ""}
            </label>
            <div className="flex gap-1.5">
              {BLOCKS.map((b) => {
                const selected = mode.kind === "add" ? blocks.includes(b) : block === b;
                return (
                  <button
                    key={b}
                    onClick={() => {
                      if (mode.kind === "add") {
                        setBlocks((prev) =>
                          prev.includes(b)
                            ? prev.length > 1
                              ? prev.filter((x) => x !== b)
                              : prev // always keep at least one block
                            : [...prev, b]
                        );
                      } else {
                        setBlock(b);
                      }
                    }}
                    className={`flex-1 py-2 rounded-lg text-sm font-semibold transition-colors ${
                      selected ? "bg-sky text-white" : "bg-cream text-charcoal hover:bg-sand/30"
                    }`}
                  >
                    {b}
                  </button>
                );
              })}
            </div>
            {mode.kind === "add" && blocks.length > 1 && (
              <p className="text-[11px] text-warm-gray/70 mt-1">
                Creates one copy of this task in each selected block ({blocks.join(" + ")}).
              </p>
            )}
          </div>

          {/* Assignees */}
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wider text-warm-gray/60 mb-1 block">
              Assigned to
            </label>
            <div className="flex flex-wrap gap-2">
              {activeMembers.map((m) => {
                const selected = assignees.includes(m.name);
                return (
                  <button
                    key={m.id}
                    onClick={() => toggleAssignee(m.name)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium border transition-colors ${
                      selected
                        ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                        : "bg-white text-warm-gray border-card-border hover:bg-cream"
                    }`}
                  >
                    {selected && <Check className="w-3.5 h-3.5" />}
                    {m.name}
                  </button>
                );
              })}
            </div>
            {activeMembers.length === 0 && (
              <p className="text-xs text-warm-gray italic">No active team members.</p>
            )}
          </div>

          {/* Animal */}
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wider text-warm-gray/60 mb-1 block">
              Animal (optional)
            </label>
            <input
              list="modal-animal-list"
              value={animal}
              onChange={(e) => setAnimal(e.target.value)}
              placeholder="Start typing..."
              className="w-full px-3 py-2 text-sm border border-card-border rounded-lg text-charcoal placeholder:text-warm-gray/50 focus:outline-none focus:ring-2 focus:ring-sand/50"
            />
            <datalist id="modal-animal-list">
              {sortedAnimals.map((a) => (
                <option key={a.slug} value={a.name} />
              ))}
            </datalist>
          </div>

          {/* Note */}
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wider text-warm-gray/60 mb-1 block">
              Note (optional)
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Use the small halter"
              rows={2}
              className="w-full px-3 py-2 text-sm border border-card-border rounded-lg text-charcoal placeholder:text-warm-gray/50 focus:outline-none focus:ring-2 focus:ring-sand/50 resize-none"
            />
          </div>

          {/* Tags — a task can carry several; the filter chips match any. */}
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wider text-warm-gray/60 mb-1 block">
              Tags
            </label>
            <div className="flex flex-wrap gap-1.5">
              {/* Include any tag already on the task even if it isn't in the
                  standard options (e.g. legacy "weight"). */}
              {[...TAG_OPTIONS, ...tags.filter((t) => !TAG_OPTIONS.includes(t))].map((c) => {
                const selected = tags.includes(c);
                return (
                  <button
                    key={c}
                    onClick={() =>
                      setTags((prev) =>
                        prev.includes(c) ? prev.filter((t) => t !== c) : [...prev, c]
                      )
                    }
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                      selected
                        ? "bg-sky text-white border-sky"
                        : `bg-white border-card-border hover:bg-cream ${categoryMeta[c]?.color ?? "text-charcoal"}`
                    }`}
                  >
                    {selected && <Check className="w-3 h-3" />}
                    {categoryMeta[c]?.label ?? c}
                  </button>
                );
              })}
            </div>
            {tags.includes("admin") && (
              <p className="text-[11px] text-warm-gray/70 mt-1">
                Admin tasks only show on the Admin page, not the daily routine.
              </p>
            )}
          </div>

          {/* Duplicate + Delete (edit mode only) */}
          {mode.kind === "edit" && (
            <div className="pt-3 border-t border-card-border">
              {!confirmDelete ? (
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    onClick={async () => {
                      if (saving) return;
                      setSaving(true);
                      try {
                        await duplicateTask(mode.blockIdx, mode.taskIdx);
                        onClose();
                      } finally {
                        setSaving(false);
                      }
                    }}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 text-sm text-sky-dark hover:bg-sky/10 px-3 py-2 rounded-lg transition-colors disabled:opacity-50"
                    title="Makes a copy at the bottom of this time block — drag it wherever you want"
                  >
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Copy className="w-4 h-4" />}
                    Duplicate task
                  </button>
                  <button
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 text-sm text-red-600 hover:bg-red-50 px-3 py-2 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                    Delete task
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200">
                  <span className="text-sm text-red-700 flex-1">
                    {mode.kind === "edit" && mode.task.templateId
                      ? applyScope === "series"
                        ? "Delete this repeating task from every day? It will stop coming back."
                        : "Delete only today's copy? It will still appear on other days."
                      : "Delete this task?"}
                  </span>
                  <button
                    onClick={handleDelete}
                    disabled={saving}
                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-red-500 text-white text-sm font-semibold rounded-lg hover:bg-red-600 disabled:opacity-50"
                  >
                    {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                    Yes, delete
                  </button>
                  <button
                    onClick={() => setConfirmDelete(false)}
                    className="px-3 py-1.5 bg-white border border-card-border text-charcoal text-sm rounded-lg hover:bg-cream"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-card-border flex items-center justify-end gap-2 shrink-0">
          <button
            onClick={requestClose}
            className="px-4 py-2 text-sm font-medium text-charcoal bg-white border border-card-border rounded-lg hover:bg-cream transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={save}
            disabled={
              !text.trim() ||
              saving ||
              (mode.kind === "add" && repeat === "custom" && customDays.length === 0)
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-bold text-white bg-sidebar rounded-lg hover:bg-sidebar-light disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            {mode.kind === "add" ? "Add task" : "Save changes"}
          </button>
        </div>
      </div>
    </div>
  );
}
