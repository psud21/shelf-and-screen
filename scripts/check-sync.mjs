import assert from "node:assert/strict";
import { blankMedia } from "../lib/media.ts";
import {
  applyImport,
  baseValue,
  findMatch,
  markSent,
  outgoing,
  planImport,
  readServiceExport,
  scoreFrom,
  serviceValue,
} from "../lib/sync.ts";

const today = "2026-11-27";
let n = 0;
const make = (extra) => ({ ...blankMedia(), id: `id-${++n}`, status: "finished", ...extra });

/* ---------- values and bases ---------- */
const fromGoodreads = make({
  kind: "book",
  title: "Rebecca",
  creator: "Daphne du Maurier",
  score: 80,
  source: "Goodreads",
  sourceRating: "4.0/5",
  metadata: { "Book Id": "17899948" },
});
assert.equal(serviceValue(fromGoodreads, "goodreads"), 4);
assert.equal(baseValue(fromGoodreads, "goodreads"), 4);
assert.equal(baseValue({ ...fromGoodreads, sourceRating: "0/5" }, "goodreads"), null);
assert.equal(baseValue({ ...fromGoodreads, source: "Manual" }, "goodreads"), undefined);
assert.equal(
  baseValue({ ...fromGoodreads, sync: { goodreads: { value: 3.5, at: today } } }, "goodreads"),
  3.5,
);
assert.equal(scoreFrom(4.25, "goodreads"), 85);
assert.equal(scoreFrom(77, "criticker"), 77);

const fromCriticker = make({
  kind: "movie",
  title: "Parasite",
  year: "2019",
  score: 98,
  source: "Criticker",
  sourceRating: "98/100",
  sourceId: "tt6751668",
  ratedAt: "2024-09-14",
});
assert.equal(baseValue(fromCriticker, "criticker"), 98);

/* ---------- reading the real export formats ---------- */
const goodreadsFile = [
  "Book Id,Title,Author,ISBN,ISBN13,My Rating,Year Published,Original Publication Year,Date Read,Date Added,Exclusive Shelf",
  '17899948,Rebecca,Daphne du Maurier,"=""""","=""""",5.0,2013,1938,,2023/10/12,read',
  '1,New Book,Someone,"=""""","=""""",0,2020,2020,,2026/11/01,to-read',
].join("\n");
const goodreads = readServiceExport(goodreadsFile, "goodreads").incoming;
assert.equal(goodreads.length, 2);
assert.equal(goodreads[0].value, 5);
assert.equal(goodreads[1].value, null);
const critickerFile = [
  "Rating, Film Name, Year, Date Rated, Date Watched, Mini Review, URL, IMDB ID",
  '91,"Parasite",2019,"20 Nov 2026","","","https://www.criticker.com/film/Parasite-2019/","tt6751668"',
  '70,"Fresh Film",2025,"21 Nov 2026","","","https://www.criticker.com/film/Fresh/","tt9999999"',
].join("\n");
const criticker = readServiceExport(critickerFile, "criticker").incoming;
assert.equal(criticker[0].value, 91);
assert.equal(criticker[0].ratedAt, "2026-11-20");

/* ---------- matching ---------- */
assert.equal(findMatch([fromGoodreads], goodreads[0].item, "goodreads"), fromGoodreads);
assert.equal(
  findMatch([{ ...fromGoodreads, metadata: {} }], goodreads[0].item, "goodreads")?.id,
  fromGoodreads.id,
);
assert.equal(findMatch([fromCriticker], criticker[0].item, "criticker"), fromCriticker);
assert.equal(
  findMatch([{ ...fromCriticker, title: "Gisaengchung" }], criticker[0].item, "criticker")?.id,
  fromCriticker.id,
);
assert.equal(findMatch([fromCriticker], criticker[1].item, "criticker"), undefined);

/* ---------- three-way decisions ---------- */
// Only the service changed (here == base): take theirs.
let plan = planImport([fromGoodreads], goodreads, "goodreads");
assert.equal(plan.differences.length, 1);
assert.equal(plan.differences[0].suggested, "theirs");
assert.equal(plan.differences[0].conflict, false);
assert.equal(plan.additions.map((item) => item.title).join(), "New Book");

// Only you changed (there == base): keep yours.
const changedHere = { ...fromGoodreads, score: 100 };
plan = planImport([changedHere], [{ ...goodreads[0], value: 4 }], "goodreads");
assert.equal(plan.differences[0].suggested, "mine");
assert.equal(plan.differences[0].conflict, false);

// Both changed, Criticker dates decide; without dates, yours is kept and flagged.
const bothCriticker = { ...fromCriticker, score: 95, ratedAt: "2026-11-01" };
plan = planImport([bothCriticker], criticker, "criticker");
assert.equal(plan.differences[0].conflict, true);
assert.equal(plan.differences[0].suggested, "theirs");
plan = planImport([{ ...bothCriticker, ratedAt: "2026-11-25" }], criticker, "criticker");
assert.equal(plan.differences[0].suggested, "mine");
plan = planImport([{ ...fromGoodreads, score: 60 }], goodreads, "goodreads");
assert.equal(plan.differences[0].conflict, true);
assert.equal(plan.differences[0].suggested, "mine");

// Agreeing titles and titles unrated on the service are not differences.
plan = planImport([{ ...fromGoodreads, score: 100 }], goodreads, "goodreads");
assert.equal(plan.matching.length, 1);
plan = planImport([fromGoodreads], [{ ...goodreads[0], value: null }], "goodreads");
assert.equal(plan.onlyHere.length, 1);

/* ---------- applying ---------- */
plan = planImport([fromGoodreads, fromCriticker], goodreads, "goodreads");
const applied = applyImport([fromGoodreads, fromCriticker], plan, {}, "goodreads", today);
assert.equal(applied.updated, 1);
assert.equal(applied.items[0].score, 100);
assert.deepEqual(applied.items[0].sync, {
  goodreads: { value: 5, at: today, shelf: "finished", completedAt: "" },
});
assert.equal(applied.items[1], fromCriticker);
// Choosing "mine" keeps your score but still records what the service holds.
const kept = applyImport([fromGoodreads], plan, { [fromGoodreads.id]: "mine" }, "goodreads", today);
assert.equal(kept.items[0].score, 80);
assert.equal(kept.items[0].sync.goodreads.value, 5);
assert.deepEqual(
  outgoing(kept.items, "goodreads").send.map((item) => item.id),
  [fromGoodreads.id],
);
// Taking a rating finishes a title that was still planned.
const planned = { ...fromGoodreads, status: "planned" };
assert.equal(
  applyImport([planned], planImport([planned], goodreads, "goodreads"), {}, "goodreads", today)
    .items[0].status,
  "finished",
);

/* ---------- sending ---------- */
const manual = make({ kind: "book", title: "Added here", score: 70 });
const manualUnrated = make({ kind: "book", title: "Want to read", score: null, status: "planned" });
const changedFilm = { ...fromCriticker, score: 90 };
const newFilm = make({ kind: "movie", title: "New here", score: 75, sourceId: "tt1" });
const unratedFilm = make({ kind: "movie", title: "Unrated", score: null });
const library = [
  fromGoodreads,
  changedHere,
  manual,
  manualUnrated,
  fromCriticker,
  changedFilm,
  newFilm,
  unratedFilm,
];
assert.deepEqual(
  outgoing(library, "goodreads").send.map((item) => item.title),
  // Unchanged titles stay out; changed, new and never-sent want-to-read books go.
  ["Rebecca", "Added here", "Want to read"],
);
const out = outgoing(library, "criticker");
assert.deepEqual(
  out.send.map((item) => item.title),
  ["New here"],
);
assert.deepEqual(
  out.byHand.map((item) => item.score),
  [90],
);
// After marking as sent, nothing is outstanding.
const sent = markSent(library, new Set(library.map((item) => item.id)), "criticker", today);
assert.deepEqual(outgoing(sent, "criticker"), { send: [], byHand: [] });
assert.equal(sent.find((item) => item.title === "Unrated").sync.criticker.value, null);

console.log(
  "PASS: service values and bases, real export formats, matching by ID, ISBN or title, three-way decisions with dates, applying choices, and what goes out next.",
);
