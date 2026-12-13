import assert from "node:assert/strict";
import { blankMedia, mediaSchema } from "../lib/media.ts";
import { statsFor, calendar, readingPace, comparisonStep, meanScore } from "../lib/statistics.ts";
import { ratingPeers, scorePosition, saveEdit, undoEdit } from "../lib/activity.ts";
import { reorderQueue, queueItems } from "../lib/queue.ts";
import { seriesSlots, sortBooks, packShelves } from "../lib/bookshelf.mjs";
const make = (title, patch = {}) => mediaSchema.parse({ ...blankMedia(), title, ...patch });
const book = make("Book", {
  series: "Example",
  seriesNumber: "1",
  pageCount: 300,
  status: "progress",
  progress: "50%",
  diary: [
    { date: "2024-02-27", action: "progress", detail: "Page 70 of 300" },
    { date: "2024-02-27", action: "progress", detail: "Page 90 of 300" },
    { date: "2024-02-29", action: "progress", detail: "50%" },
  ],
});
const today = "2024-03-01";
assert.deepEqual(readingPace(book, today), { rate: 30, remaining: 150, estimate: "2024-03-06" });
assert.equal(readingPace({ ...book, diary: book.diary.slice(0, 2) }, today), null);
assert.equal(
  readingPace(
    { ...book, diary: [...book.diary, { date: today, action: "progress", detail: "10%" }] },
    today,
  ),
  null,
);
assert.equal(readingPace(make("Empty"), today), null);
const movies = [0, 79, 80, 80, 100].map((score, i) =>
  make("Film " + i, {
    kind: "movie",
    score,
    status: "finished",
    year: i < 2 ? "1998" : "2001",
    creator: i < 3 ? "Director" : "Other",
    genre: "Drama, Adventure",
    recommendedBy: i % 2 ? "One" : "Two",
    completedAt: "2024-02-29",
  }),
);
const tv = make("Show", { kind: "tv", score: 73 });
const season = make("Show - Season 1", { kind: "tv", score: 83 });
const other = make("Third", {
  series: "Example",
  seriesNumber: "3",
  status: "finished",
  completedAt: "2023-01-01",
  genre: "Drama",
  score: 96,
});
const all = [...movies, book, other, tv, season, make("Unrated")];
const old = structuredClone(all);
const stats = statsFor(all, today);
assert.deepEqual(
  stats.distribution.map((b) => b.items.length),
  [1, 0, 0, 0, 0, 0, 0, 2, 3, 2],
);
assert.equal(meanScore(movies), 68);
assert.equal(stats.series[0].items.length, 2);
assert.equal(stats.directors[0].label, "Other");
assert.equal(stats.sources.length, 2);
const jointlyRecommended = statsFor(
  [{ ...movies[2], recommendedBy: "One; Two; one" }, movies[1]],
  today,
);
assert.deepEqual(
  jointlyRecommended.sources.map(({ label, items }) => [label, items.length]),
  [
    ["One", 2],
    ["Two", 1],
  ],
);
assert.deepEqual(
  stats.decades.map((g) => g.label),
  ["1990s", "2000s"],
);
assert.deepEqual(
  stats.genresByYear.map((y) => y.year),
  ["2024", "2023"],
);
const days = calendar(stats.events, 2024);
assert.equal(days.length, 366);
assert.equal(calendar([], 2025).length, 365);
assert.equal(days[59].date, "2024-02-29");
assert.equal(days[59].events.length, 6);
assert.equal(days[57].items.length, 1);
assert.equal(days[57].events.length, 2);
assert.equal(ratingPeers(all, tv).length, 0);
const peers = ratingPeers(all, movies[1]);
assert.equal(peers.length, 4);
assert.deepEqual(scorePosition(peers, 80), { rank: 2, percentile: 25, ties: 2 });
assert.deepEqual(scorePosition([], 0), { rank: 1, percentile: null, ties: 0 });
assert.equal(comparisonStep(peers, { low: -1, high: 101 }).opponent.score, 80);
assert.equal(comparisonStep(peers, { low: 80, high: 100 }).suggested, 90);
assert.deepEqual(comparisonStep(peers, { low: 79, high: 81 }), {
  opponent: undefined,
  suggested: 80,
});
assert.equal(comparisonStep(peers, { low: 100, high: 101 }).suggested, 100);
assert.equal(comparisonStep(peers, { low: -1, high: 0 }).suggested, 0);
const grouped = seriesSlots(sortBooks([other, book], "series", true));
assert.equal(grouped[1].missingVolume, "2");
assert.equal(packShelves(grouped, 200).flat().length, 3);
assert.deepEqual(seriesSlots([other]), [other]);
assert.equal(seriesSlots([book, { ...other, seriesNumber: "3.5" }]).length, 2);
const [pinned] = saveEdit([book], book, { ...book, pinned: true }, new Date());
assert.equal(pinned.pinned, true);
assert.deepEqual(undoEdit([pinned], pinned, book), [book]);
const queue = [make("A", { priority: true }), make("B"), make("C"), book];
const custom = (items) => queueItems(items, { sort: "custom" }).map((i) => i.id);
const ids = custom(queue);
const moved = reorderQueue(queue, ids, ids[2], ids[0]);
assert.deepEqual(custom(moved), [ids[2], ids[0], ids[1]]);
assert.deepEqual(
  custom(moved.map((i) => mediaSchema.parse(JSON.parse(JSON.stringify(i))))),
  custom(moved),
);
assert.throws(() => reorderQueue(moved, ids, ids[0], ids[1]), /changed elsewhere/);
assert.equal(moved[3], book);
assert.equal(queueItems(moved)[0].title, "A");
assert.deepEqual(all, old);
