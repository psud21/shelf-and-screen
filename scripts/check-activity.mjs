import assert from "node:assert/strict";
import { blankMedia, mediaSchema } from "../lib/media.ts";
import {
  saveEdit,
  undoEdit,
  compareScore,
  progressDraft,
  diaryEntries,
  checkedRemove,
  EditConflict,
} from "../lib/activity.ts";
import { outgoing, markSent } from "../lib/sync.ts";
import { yearStats } from "../lib/home.ts";
import { yearHighlights, suggestions } from "../lib/insights.ts";

const now = new Date(2026, 6, 10, 12);
const today = "2026-07-10";
const book = (title, patch = {}) => mediaSchema.parse({ ...blankMedia(), title, ...patch });
const original = book("First", {
  source: "Goodreads",
  sourceRating: "0/5",
  pageCount: 320,
  creator: "A. Person",
  series: "Stories",
  seriesNumber: "1",
  genre: "Mystery",
});
assert.deepEqual(outgoing([original], "goodreads").send, []);
const draft = progressDraft(original, 23, false);
assert.throws(() => progressDraft(original, 321, false));
assert.throws(() => progressDraft(original, 101, true));
assert.throws(() => progressDraft(original, -1, false));
assert.equal(
  progressDraft({ ...original, pageCount: undefined, progress: "Page 5 of 125" }, 12, false)
    .progress,
  "Page 12 of 125",
);
const [started] = saveEdit([original], original, draft, now);
assert.equal(started.progress, "Page 23 of 320");
assert.equal(started.activityAt, now.toISOString());
assert.equal(started.diary[0].action, "progress");
assert.equal(started.sync.goodreads.shelf, "planned");
assert.equal(outgoing([started], "goodreads").send.length, 1);
const [synced] = markSent([started], new Set([started.id]), "goodreads", today);
assert.deepEqual(outgoing([synced], "goodreads").send, []);
const [updated] = saveEdit([synced], synced, progressDraft(synced, 50, true), now);
assert.equal(updated.progress, "50%");
assert.deepEqual(outgoing([updated], "goodreads").send, []);
const [done] = saveEdit([updated], updated, { ...updated, status: "finished", score: 87 }, now);
assert.equal(done.completedAt, today);
assert.equal(done.ratedAt, today);
assert.equal(done.score, 87);
assert.throws(() => saveEdit([done], updated, progressDraft(updated, 60, true), now), EditConflict);
const [later] = saveEdit([done], done, { ...done, completedAt: "2026-05-01" }, now);
// Marking an older download sent must leave a later date change pending.
const [sent] = markSent([later], new Set([later.id]), "goodreads", today, [done]);
assert.equal(outgoing([sent], "goodreads").send.length, 1);
assert.equal(sent.score, 87);
const [again] = saveEdit([later], later, { ...later, score: 90 }, now, today);
assert.equal(again.completedAt, "2026-05-01");
const highlights = yearHighlights([again], "2026");
assert.deepEqual(highlights.months, [0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0]);
assert.equal(highlights.top.score, 90);
assert.equal(yearStats([again], "2026").pages, 640);
assert.equal(diaryEntries([again]).find((e) => e.action === "finish").score, 87);
assert.deepEqual(undoEdit([again], again, later), [later]);
assert.throws(() => checkedRemove([again], later));
assert.throws(() => saveEdit([], later, again, now), /removed/);
const [reopened] = saveEdit([done], done, { ...done, status: "progress", completedAt: "" }, now);
const [rechecked] = saveEdit([reopened], reopened, { ...reopened, status: "finished" }, now);
assert.equal(yearHighlights([rechecked], "2026").count, 1);
const legacy = book("Legacy", { status: "finished", completedAt: "2024-05-01", score: 0 });
const [rewatched] = saveEdit([legacy], legacy, { ...legacy, score: 50 }, now, today);
assert.equal(yearStats([rewatched], "2024").average, 0);
const unknown = book("Rated", { status: "finished", ratedAt: "2024-08-01", score: 77 });
const [changed] = saveEdit([unknown], unknown, { ...unknown, score: 85 }, now);
assert.deepEqual(
  diaryEntries([changed]).map((e) => [e.date, e.action, e.score]),
  [
    [today, "rating", 85],
    ["2024-08-01", "rating", 77],
  ],
);
assert.equal(yearStats([changed], "2026").books, 0);
assert.equal(yearStats([changed], "2026").ratingsOnly, 1);
assert.match(compareScore([done, legacy, unknown], done, 0), /Tied with Legacy/);
assert.equal(
  compareScore(
    [done, legacy, unknown, { ...again, id: "movie", kind: "movie", score: 20 }],
    done,
    50,
  ),
  "Above Legacy (0), below Rated (77).",
);
const queue = [
  again,
  book("Second", { series: "Stories", seriesNumber: "2" }),
  book("Third", { series: "Stories", seriesNumber: "3" }),
  book("Another", { creator: "A. Person" }),
  book("Short", { pageCount: 160 }),
];
const before = structuredClone(queue);
const picks = suggestions(queue);
assert.deepEqual(
  picks.map((p) => p.item.title),
  ["Second", "Another", "Short"],
);
assert.match(picks[1].why, /First 90/);
assert.deepEqual(queue, before);
