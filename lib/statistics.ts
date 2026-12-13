import { diaryEntries, type Entry } from "./activity.ts";
import { getPageCount, readingFraction } from "./bookshelf.mjs";
import { type Media } from "./media.ts";
import { normalizeText } from "./normalize.mjs";

export type Group = { label: string; items: Media[] };
export const meanScore = (items: Media[]) => {
  const rated = items.filter((i) => i.score !== null);
  return rated.length
    ? Math.round(rated.reduce((total, i) => total + i.score!, 0) / rated.length)
    : null;
};
export function groupTitles(
  items: Media[],
  field: (i: Media) => string | string[] | undefined,
): Group[] {
  const groups = new Map<string, Group>();
  for (const item of items) {
    const raw = field(item);
    const seen = new Set<string>();
    for (const name of Array.isArray(raw) ? raw : [raw]) {
      const label = name?.trim();
      if (!label) continue;
      const key = normalizeText(label);
      if (seen.has(key)) continue;
      seen.add(key);
      const bucket = groups.get(key) ?? { label, items: [] };
      bucket.items.push(item);
      groups.set(key, bucket);
    }
  }
  return [...groups.values()].sort(
    (a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label),
  );
}
export function scoreBins(items: Media[]) {
  const bins: Group[] = Array.from({ length: 10 }, (_, i) => ({
    label: i * 10 + "–" + (i === 9 ? 100 : i * 10 + 9),
    items: [],
  }));
  for (const item of items)
    if (item.score !== null) bins[Math.min(9, Math.floor(item.score / 10))].items.push(item);
  return bins;
}
export type Bounds = { low: number; high: number };
export function comparisonStep(peers: Media[], { low, high }: Bounds) {
  const options = peers.filter((i) => i.score! > low && i.score! < high);
  const opponent = high - low > 2 ? options[Math.floor(options.length / 2)] : undefined;
  const suggested =
    low < 0
      ? Math.max(0, high - 1)
      : high > 100
        ? Math.min(100, low + 1)
        : Math.round((low + high) / 2);
  return { opponent, suggested };
}
const dayMs = 86400000;
export function calendar(entries: Entry[], year: number) {
  const byDate = new Map<string, Entry[]>();
  for (const entry of entries) {
    const day = byDate.get(entry.date) ?? [];
    day.push(entry);
    byDate.set(entry.date, day);
  }
  const start = Date.UTC(year, 0, 1);
  const length = (Date.UTC(year + 1, 0, 1) - start) / dayMs;
  return Array.from({ length }, (_, i) => {
    const date = new Date(start + i * dayMs).toISOString().slice(0, 10);
    const events = byDate.get(date) ?? [];
    return { date, events, items: [...new Set(events.map((e) => e.item))] };
  });
}

// Only use progress observed on distinct dates, restarting after a reset.
// A current position by itself says nothing about reading speed.
export function readingPace(item: Media, today: string) {
  const pages = getPageCount(item);
  if (!pages || item.kind !== "book" || item.status !== "progress") return null;
  let first: { date: string; page: number } | undefined, last: typeof first;
  for (const e of item.diary ?? []) {
    if (e.action === "start" || e.action === "finish") {
      first = undefined;
      last = undefined;
      continue;
    }
    if (e.action !== "progress" || !e.detail || e.date > today) continue;
    const fraction = readingFraction({ ...item, progress: e.detail });
    if (fraction === null) continue;
    const page = Math.round(fraction * pages);
    if (!first || !last || page < last.page || e.date < last.date) first = { date: e.date, page };
    last = { date: e.date, page };
    if (first.date === e.date) first = last;
  }
  if (!first || !last || first.date === last.date || last.page <= first.page || last.page >= pages)
    return null;
  const rate =
    ((last.page - first.page) * dayMs) / (Date.parse(last.date) - Date.parse(first.date));
  if (!Number.isFinite(rate) || rate <= 0) return null;
  const remaining = pages - last.page;
  const duration = Math.ceil(remaining / rate);
  return {
    rate,
    remaining,
    estimate:
      duration <= 3650
        ? new Date(Date.parse(today) + duration * dayMs).toISOString().slice(0, 10)
        : null,
  };
}
export function statsFor(items: Media[], today: string) {
  const events = diaryEntries(items);
  const years = [
    ...new Set(events.map((e) => e.date.slice(0, 4)).filter((y) => /^[1-9]\d{3}$/.test(y))),
  ]
    .sort()
    .reverse();
  const rated = items.filter((i) => i.score !== null);
  const films = rated.filter((i) => i.kind === "movie");
  const directors = groupTitles(films, (i) => i.creator).sort(
    (a, b) =>
      Number(b.items.length >= 2) - Number(a.items.length >= 2) ||
      meanScore(b.items)! - meanScore(a.items)!,
  );
  const decades = groupTitles(films, (i) =>
    /^\d{4}$/.test(i.year) ? i.year.slice(0, 3) + "0s" : undefined,
  ).sort((a, b) => a.label.localeCompare(b.label));
  // Queue joins multiple recommendations for the same title with semicolons.
  const sources = groupTitles(rated, (i) => i.recommendedBy?.split(";"));
  const books = items.filter((i) => i.kind === "book");
  const series = groupTitles(books, (i) => i.series);
  const reading = books
    .filter((i) => i.status === "progress")
    .map((item) => ({ item, pace: readingPace(item, today) }));
  const finishes = events.filter((e) => e.action === "finish" || e.action === "repeat");
  // Use unique titles within each year so rereads don't inflate genre counts.
  const genresByYear = years
    .map((year) => {
      const titles = [
        ...new Set(finishes.filter((e) => e.date.startsWith(year)).map((e) => e.item)),
      ];
      return { year, groups: groupTitles(titles, (i) => i.genre.split(/[,;/|]/)) };
    })
    .filter((row) => row.groups.length);
  return {
    events,
    years,
    rated,
    distribution: scoreBins(rated),
    directors,
    decades,
    sources,
    series,
    reading,
    genresByYear,
  };
}
