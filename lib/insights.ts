import { type Media } from "./media.ts";
import { getPageCount } from "./bookshelf.mjs";
import { queueItems } from "./queue.ts";
import { normalizeText } from "./normalize.mjs";
import { diaryEntries } from "./activity.ts";

const tags = (i: Media) =>
  i.genre
    .split(/[,;/|]/)
    .map((s) => s.trim())
    .filter(Boolean);

export function suggestions(items: Media[]) {
  const queue = queueItems(items);
  const read = items.filter((i) => i.status === "finished");
  const seriesMatch = (a: Media, b: Media) =>
    a.kind === b.kind && !!a.series && normalizeText(a.series) === normalizeText(b.series);
  const candidates = queue.filter(
    (i) =>
      !i.seriesNumber ||
      !queue.some(
        (j) =>
          seriesMatch(i, j) &&
          Number(j.seriesNumber) > 0 &&
          Number(j.seriesNumber) < Number(i.seriesNumber),
      ),
  );
  const all = [...new Map((candidates.length ? candidates : queue).map((i) => [i.id, i])).values()];
  const picks: { item: Media; why: string }[] = [];
  function pick(options: Media[], reason: (item: Media) => string) {
    const available = options.filter((i) => !picks.some((p) => p.item.id === i.id));
    if (available.length) {
      const item = available[0];
      picks.push({ item, why: reason(item) });
    }
  }
  const sequel = all.filter(
    (i) =>
      Number(i.seriesNumber) > 1 &&
      read.some((j) => seriesMatch(i, j) && Number(j.seriesNumber) === Number(i.seriesNumber) - 1),
  );
  pick(sequel, (i) => "Next in " + i.series);
  const favourites = read.filter((i) => (i.score ?? 0) >= 80).sort((a, b) => b.score! - a.score!);
  const match = (i: Media) =>
    favourites.find(
      (j) =>
        i.kind === j.kind && i.creator && normalizeText(j.creator) === normalizeText(i.creator),
    );
  pick(all.filter(match), (i) => "You gave " + match(i)!.title + " " + match(i)!.score + "/100");
  const genres = (i: Media) =>
    tags(i).find((t) =>
      favourites.some(
        (j) => j.kind === i.kind && tags(j).some((g) => normalizeText(t) === normalizeText(g)),
      ),
    );
  if (picks.length < 2)
    pick(
      all.filter((i) => genres(i)),
      (i) => genres(i) + " · a favorite genre",
    );
  const short = all.filter(
    (i) =>
      (i.kind === "book" && getPageCount(i) && getPageCount(i)! <= 300) ||
      (i.kind === "movie" && i.runtime && i.runtime <= 110),
  );
  pick(short, (i) =>
    i.kind === "book" ? getPageCount(i) + " pages" : "Only " + i.runtime + " min",
  );
  const seen = new Set(picks.map((p) => p.item.id));
  const rest = all
    .filter((i) => !seen.has(i.id))
    .map((item) => ({
      item,
      why: sequel.includes(item)
        ? "Next in " + item.series
        : item.priority
          ? "Top of your queue"
          : item.recommendedBy
            ? "From " + item.recommendedBy
            : "A wildcard from your queue",
    }));
  return [...picks, ...rest];
}

export function yearHighlights(items: Media[], year: string) {
  const entries = diaryEntries(items).filter(
    (e) => e.date.startsWith(year) && (e.action === "finish" || e.action === "repeat"),
  );
  const top = entries.filter((e) => e.score != null).sort((a, b) => b.score! - a.score!)[0];
  const months = Array.from(
    { length: 12 },
    (_, i) => entries.filter((e) => Number(e.date.slice(5, 7)) === i + 1).length,
  );
  function common(names: string[]) {
    const counts = new Map<string, number>();
    for (const name of names.filter(Boolean)) counts.set(name, (counts.get(name) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  }
  const genres = common(entries.flatMap((e) => tags(e.item)));
  const creator = common(entries.map((e) => e.item.creator));
  return { top, months, count: entries.length, genres, creator };
}
