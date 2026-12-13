import { importRows, parseCSV, sameMedia, type Media } from "./media.ts";
import { bookIdentifiers, goodreadsStars, imdbId } from "./service-exports.ts";

// Keeping ratings in step with Goodreads and Criticker through their export and
// import files. Neither service lets another app change ratings directly, so a
// sync is: bring in their export, decide each difference, then send a file of
// your changes. Each title remembers what a service held at the last sync (its
// "base"), which tells which side changed since: a three-way comparison.

export type Service = "goodreads" | "criticker";
export const serviceNames: Record<Service, string> = {
  goodreads: "Goodreads",
  criticker: "Criticker",
};

/** Your rating in the service's own terms: Goodreads stars, or Criticker's 0–100. */
export function serviceValue(item: Media, service: Service): number | null {
  if (item.score === null) return null;
  return service === "goodreads" ? goodreadsStars(item.score) : item.score;
}

/** A service value turned back into your 0–100 score. */
export function scoreFrom(value: number, service: Service): number {
  return service === "goodreads" ? Math.round(value * 20) : Math.round(value);
}

const ratingIn = (sourceRating: string, scale: number) => {
  const match = /^\s*([\d.]+)\s*\/\s*(\d+)/.exec(sourceRating);
  if (!match || Number(match[2]) !== scale) return undefined;
  const value = Number(match[1]);
  return value === 0 && scale === 5 ? null : value;
};

/**
 * What the service held at the last sync. Titles imported from a service before
 * syncs were recorded fall back to the rating they were imported with. Undefined
 * means unknown: never sent to that service.
 */
export function baseValue(item: Media, service: Service): number | null | undefined {
  const saved = item.sync?.[service];
  if (saved) return saved.value;
  if (service === "goodreads" && /goodreads/i.test(item.source) && item.kind === "book")
    return ratingIn(item.sourceRating, 5);
  if (service === "criticker" && /criticker/i.test(item.source) && item.kind !== "book")
    return ratingIn(item.sourceRating, 100);
  return undefined;
}

function shelfState(item: Media) {
  return { shelf: item.status, completedAt: item.status === "finished" ? item.completedAt : "" };
}

// Older libraries only stored a rating. Remember the old shelf on its first
// local edit, without treating every existing book as an outstanding change.
export function rememberShelf(previous: Media, next: Media) {
  if (
    previous.kind !== "book" ||
    next.kind !== "book" ||
    previous.sync?.goodreads?.shelf !== undefined ||
    (previous.status === next.status && previous.completedAt === next.completedAt)
  )
    return next;
  const base = baseValue(previous, "goodreads");
  return base === undefined
    ? next
    : withSyncPoint(next, "goodreads", base, previous.sync?.goodreads?.at ?? "", previous);
}

export function withSyncPoint(
  item: Media,
  service: Service,
  value: number | null,
  today: string,
  snapshot: Media = item,
): Media {
  const fields = service === "goodreads" ? shelfState(snapshot) : {};
  return { ...item, sync: { ...item.sync, [service]: { value, at: today, ...fields } } };
}

/* ---------- 1. bringing in a service's export ---------- */

export type Incoming = { item: Media; value: number | null; ratedAt: string };

/** Read a Goodreads library export or a Criticker ratings export. */
export function readServiceExport(
  text: string,
  service: Service,
): { incoming: Incoming[]; errors: string[] } {
  const rows = parseCSV(text);
  const { items, errors } = importRows(rows, {
    source: serviceNames[service],
    kind: service === "goodreads" ? "book" : "movie",
    ratingScale: service === "goodreads" ? 5 : 100,
  });
  const scale = service === "goodreads" ? 5 : 100;
  return {
    incoming: items
      .filter((item) => (service === "goodreads" ? item.kind === "book" : item.kind !== "book"))
      .map((item) => ({
        item,
        value: ratingIn(item.sourceRating, scale) ?? null,
        ratedAt: item.ratedAt || "",
      })),
    errors,
  };
}

/** The title in your library that an exported row refers to, if any. */
export function findMatch(items: Media[], incoming: Media, service: Service): Media | undefined {
  if (service === "criticker") {
    const id = imdbId(incoming);
    const byId = id && items.find((item) => item.kind !== "book" && imdbId(item) === id);
    if (byId) return byId;
  } else {
    const bookId = incoming.metadata?.["Book Id"];
    const byBookId =
      bookId && items.find((item) => item.kind === "book" && item.metadata?.["Book Id"] === bookId);
    if (byBookId) return byBookId;
    const ids = bookIdentifiers(incoming);
    const byIsbn = items.find((item) => {
      if (item.kind !== "book") return false;
      const own = bookIdentifiers(item);
      return (
        (!!ids.isbn13 && own.isbn13 === ids.isbn13) || (!!ids.isbn10 && own.isbn10 === ids.isbn10)
      );
    });
    if (byIsbn) return byIsbn;
  }
  return items.find((item) => sameMedia(item, incoming));
}

export type Choice = "theirs" | "mine";
export type Difference = {
  item: Media;
  here: number | null;
  there: number | null;
  base: number | null | undefined;
  /** What the comparison suggests; you can change it. */
  suggested: Choice;
  /** True when both sides changed since the last sync (or there was none). */
  conflict: boolean;
  reason: string;
  theirRatedAt: string;
};
export type ImportPlan = {
  // The service snapshot can differ from the local shelf even when ratings agree.
  snapshots: Map<string, Media>;
  differences: Difference[];
  /** Titles on the service that aren't in your library yet. */
  additions: Media[];
  /** Titles that already agree. */
  matching: Media[];
  /** Rated here but unrated there: they go out with your next file. */
  onlyHere: Media[];
};

export function planImport(items: Media[], incoming: Incoming[], service: Service): ImportPlan {
  const plan: ImportPlan = {
    snapshots: new Map(),
    differences: [],
    additions: [],
    matching: [],
    onlyHere: [],
  };
  const seen = new Set<string>();
  const name = serviceNames[service];
  for (const entry of incoming) {
    const item = findMatch(items, entry.item, service);
    if (!item) {
      if (!plan.additions.some((other) => sameMedia(other, entry.item)))
        plan.additions.push(entry.item);
      continue;
    }
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    plan.snapshots.set(item.id, entry.item);
    const here = serviceValue(item, service);
    const there = entry.value;
    const base = baseValue(item, service);
    if (here === there) {
      plan.matching.push(item);
      continue;
    }
    if (there === null) {
      plan.onlyHere.push(item);
      continue;
    }
    const difference = { item, here, there, base, theirRatedAt: entry.ratedAt };
    if (base !== undefined && here === base) {
      plan.differences.push({
        ...difference,
        suggested: "theirs",
        conflict: false,
        reason: `Changed on ${name}`,
      });
    } else if (base !== undefined && there === base) {
      plan.differences.push({
        ...difference,
        suggested: "mine",
        conflict: false,
        reason: "Changed here; goes out with your next file",
      });
    } else {
      // Both sides changed, or no record of a previous sync: the more recent rating
      // wins when both dates are known, otherwise yours is kept until you choose.
      const newerThere = !!entry.ratedAt && !!item.ratedAt && entry.ratedAt > item.ratedAt;
      const newerHere = !!entry.ratedAt && !!item.ratedAt && item.ratedAt > entry.ratedAt;
      plan.differences.push({
        ...difference,
        suggested: newerThere ? "theirs" : "mine",
        conflict: true,
        reason: newerThere
          ? `Changed on both; ${name}'s rating is more recent`
          : newerHere
            ? "Changed on both; yours is more recent"
            : "Different on both sides; choose which to keep",
      });
    }
  }
  return plan;
}

/**
 * Apply your decisions. Titles taking the service's rating get it; every matched
 * title records what the service now holds, so the next sync knows the base.
 */
export function applyImport(
  items: Media[],
  plan: ImportPlan,
  choices: Record<string, Choice>,
  service: Service,
  today: string,
): { items: Media[]; updated: number } {
  // Decisions are applied to the latest version of each title, so anything that
  // changed since the file was read is kept.
  const differences = new Map(
    plan.differences.map((difference) => [difference.item.id, difference]),
  );
  const matching = new Set(plan.matching.map((item) => item.id));
  const onlyHere = new Set(plan.onlyHere.map((item) => item.id));
  let updated = 0;
  const next = items.map((item) => {
    const difference = differences.get(item.id);
    if (difference) {
      const choice = choices[item.id] ?? difference.suggested;
      let changed = item;
      if (choice === "theirs" && difference.there !== null) {
        if (item.score !== difference.item.score)
          throw new Error(
            "A rating changed while you were reviewing. Reopen the file to compare again.",
          );
        changed = {
          ...item,
          score: scoreFrom(difference.there, service),
          ratedAt: difference.theirRatedAt || today,
          status:
            item.status === "planned" || item.status === "progress" ? "finished" : item.status,
        };
        updated++;
      }
      return withSyncPoint(changed, service, difference.there, today, plan.snapshots.get(item.id));
    }
    if (matching.has(item.id))
      return withSyncPoint(
        item,
        service,
        serviceValue(plan.snapshots.get(item.id)!, service),
        today,
        plan.snapshots.get(item.id),
      );
    if (onlyHere.has(item.id))
      return withSyncPoint(item, service, null, today, plan.snapshots.get(item.id));
    return item;
  });
  return { items: next, updated };
}

/* ---------- 2. sending your changes ---------- */

export type Outgoing = {
  /** Titles to put in the file for the service's importer. */
  send: Media[];
  /** Criticker titles it already has a different rating for: its importer skips these. */
  byHand: Media[];
};

/** Titles whose rating differs from what the service held at the last sync. */
export function outgoing(items: Media[], service: Service): Outgoing {
  const result: Outgoing = { send: [], byHand: [] };
  for (const item of items) {
    if (service === "goodreads" ? item.kind !== "book" : item.kind === "book") continue;
    const here = serviceValue(item, service);
    const base = baseValue(item, service);
    const point = item.sync?.goodreads;
    const bookChanged =
      service === "goodreads" &&
      point?.shelf !== undefined &&
      (point.shelf !== item.status || point.completedAt !== shelfState(item).completedAt);
    if (here === base && !bookChanged) continue;
    if (service === "criticker") {
      if (here === null) continue;
      if (typeof base === "number") result.byHand.push(item);
      else result.send.push(item);
    } else {
      // Never-synced unrated books still go, so they land on your Goodreads shelves.

      result.send.push(item);
    }
  }
  return result;
}

/** After you've imported the file (or updated by hand): remember what the service now holds. */
export function markSent(
  items: Media[],
  ids: Set<string>,
  service: Service,
  today: string,
  sent?: Media[],
): Media[] {
  const snapshot = sent && new Map(sent.map((item) => [item.id, item]));
  return items.map((item) => {
    if (!ids.has(item.id)) return item;
    const original = snapshot?.get(item.id) ?? item;
    return withSyncPoint(item, service, serviceValue(original, service), today, original);
  });
}
