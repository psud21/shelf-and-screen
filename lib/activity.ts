import { localToday } from "./calendar-date.mjs";
import { saveItem, removeItem } from "./library.ts";
import { finishedOn, type Media } from "./media.ts";
import { rememberShelf } from "./sync.ts";
import { getPageCount } from "./bookshelf.mjs";
import { splitTVTitle } from "./tv-guide.mjs";

type Event = NonNullable<Media["diary"]>[number];
export type Entry = Event & { item: Media };
export type LogMode = "progress" | "finish" | "rate" | "repeat";
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export class EditConflict extends Error {
  fields: (keyof Media)[];
  current: Media;
  constructor(current: Media, fields: (keyof Media)[]) {
    super("Another device edited this title. Review both versions before saving.");
    this.fields = fields;
    this.current = current;
  }
}

// Find the fields the user actually touched. Never replay an entire stale
// record after a GitHub retry. Store the approved values to detect a second race.
export function saveEdit(
  items: Media[],
  before: Media | undefined,
  draft: Media,
  now: Date,
  repeatDate?: string,
  approved?: Media,
) {
  const current = items.find((i) => i.id === draft.id);
  if (before && !current)
    throw new Error("This entry was removed on another device. Reload your library.");
  if (!before && current) throw new Error("This title was just added. Reload to open it.");
  const patch: Partial<Media> = {};
  const changes = (Object.keys({ ...before, ...draft }) as (keyof Media)[]).filter(
    (k) => !same(before?.[k], draft[k]),
  );
  // A progress update also asserts that the title is still in progress.
  if (changes.includes("progress") && draft.status === "progress" && !changes.includes("status"))
    changes.push("status");
  for (const k of changes) Object.assign(patch, { [k]: draft[k] });
  if (current && before) {
    const conflicts = changes.filter(
      (k) =>
        !same(current[k], before[k]) &&
        !same(current[k], draft[k]) &&
        !(approved && same(current[k], approved[k])),
    );
    if (conflicts.length) throw new EditConflict(current, conflicts);
    if (!changes.length && !repeatDate) return items;
  }
  const today = localToday(now);
  let next: Media = current ? rememberShelf(current, { ...current, ...patch }) : { ...draft };
  let events = next.diary?.slice() ?? [];
  const scored = next.score !== null && next.score !== (current?.score ?? null);
  // Preserve the original date and score for records created before the diary.
  if (
    current &&
    (scored || repeatDate) &&
    !events.some((e) => e.action === "finish" || e.action === "rating" || e.action === "repeat")
  ) {
    const date = finishedOn(current);
    if (date && current.status === "finished")
      events.push({ action: "finish", date, score: current.score });
    else if (
      current.score !== null &&
      current.ratedAt &&
      /^\d{4}-\d{2}-\d{2}$/.test(current.ratedAt)
    )
      events.push({ action: "rating", date: current.ratedAt, score: current.score });
  }
  if (scored) next.ratedAt = today;
  else if (current && next.score === null && current.score !== null) next.ratedAt = "";
  const finish = next.status === "finished" && current?.status !== "finished";
  const progress =
    next.status === "progress" && next.progress !== current?.progress && !!next.progress;
  const started = next.status === "progress" && current?.status !== "progress";
  if (finish) next.completedAt = next.completedAt || today;
  if (
    current?.status === "finished" &&
    next.status !== "finished" &&
    !changes.includes("completedAt")
  )
    next.completedAt = "";
  // Rechecking a final episode corrects the finish. Only an explicit repeat adds another.
  if (finish || (current?.status === "finished" && next.status !== "finished"))
    events = events.filter((e) => e.action !== "finish");
  if (finish || progress || started || scored || repeatDate) next.activityAt = now.toISOString();
  if (repeatDate) events.push({ action: "repeat", date: repeatDate, score: next.score });
  else if (finish) events.push({ action: "finish", date: next.completedAt, score: next.score });
  else if (scored) events.push({ action: "rating", date: today, score: next.score });
  if (progress) events.push({ action: "progress", date: today, detail: next.progress });
  else if (started) events.push({ action: "start", date: today });
  if (events.length || next.diary) next.diary = events;
  return saveItem(items, next);
}

export function checkedRemove(items: Media[], expected: Media) {
  if (
    !same(
      items.find((i) => i.id === expected.id),
      expected,
    )
  )
    throw new Error("The saved entry changed. Reload before removing it.");
  return removeItem(items, expected.id);
}

// Undo only the exact commit we just made. Keep unrelated edits to other titles.
export function undoEdit(items: Media[], saved: Media, prior?: Media) {
  const rest = checkedRemove(items, saved);
  return prior ? saveItem(items, prior) : rest;
}

export function diaryEntries(items: Media[]): Entry[] {
  const rows: Entry[] = [];
  for (const item of items) {
    const events = item.diary ?? [];
    const date = finishedOn(item);
    const finish = events.filter((e) => e.action === "finish").at(-1);
    for (const e of [...events].reverse()) {
      if (e.action === "finish") continue;
      rows.push({ ...e, item });
    }
    if (date && item.status === "finished") {
      rows.push({ item, action: "finish", date, score: finish ? finish.score : item.score });
    } else if (
      !date &&
      item.ratedAt &&
      item.score !== null &&
      !events.some((e) => e.action === "rating" || e.action === "repeat")
    ) {
      rows.push({ item, action: "rating", date: item.ratedAt, score: item.score });
    }
  }
  return rows.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      (b.item.activityAt || b.item.addedAt).localeCompare(a.item.activityAt || a.item.addedAt),
  );
}

export function progressDraft(item: Media, value: number, percent: boolean): Media {
  const total = getPageCount(item);
  const max = percent ? 100 : (total ?? 30000);
  if (!Number.isInteger(value) || value < 0 || value > max)
    throw new Error("Enter a whole number from 0 to " + max + ".");
  return {
    ...item,
    status: "progress",
    progress: percent ? value + "%" : "Page " + value + (total ? " of " + total : ""),
  };
}

export function ratingPeers(items: Media[], target: Media) {
  const season = (item: Media) => item.kind === "tv" && splitTVTitle(item.title).number !== null;
  return items
    .filter(
      (i) =>
        i.id !== target.id &&
        i.kind === target.kind &&
        i.score !== null &&
        season(i) === season(target),
    )
    .sort((a, b) => a.score! - b.score! || a.title.localeCompare(b.title));
}

// Tied scores share a rank. The percentile is the fraction strictly below.
export function scorePosition(peers: Media[], score: number) {
  const above = peers.filter((i) => i.score! > score).length;
  const lower = peers.filter((i) => i.score! < score).length;
  return {
    rank: above + 1,
    percentile: peers.length ? Math.round((lower * 100) / peers.length) : null,
    ties: peers.length - above - lower,
  };
}

export function compareScore(items: Media[], target: Media, score: number) {
  const peers = ratingPeers(items, target);
  const tie = peers.find((i) => i.score === score);
  const lower = peers.filter((i) => i.score! < score).at(-1),
    upper = peers.find((i) => i.score! > score);
  const label = (i: Media) => i.title + " (" + i.score + ")";
  if (tie) {
    const nearest =
      lower && upper
        ? score - lower.score! <= upper.score! - score
          ? lower
          : upper
        : lower || upper;
    return (
      "Tied with " +
      label(tie) +
      (nearest ? ", " + (nearest === lower ? "above " : "below ") + label(nearest) : "") +
      "."
    );
  }
  if (lower && upper) return "Above " + label(lower) + ", below " + label(upper) + ".";
  return lower ? "Above " + label(lower) + "." : upper ? "Below " + label(upper) + "." : "";
}
