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
  shelfKey,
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

/* ---------- shelves and finish dates on Goodreads ---------- */
{
  const { goodreadsExport } = await import("../lib/service-exports.ts");
  const head = "Book Id,Title,Author,ISBN13,My Rating,Number of Pages,Date Read,Exclusive Shelf\n";
  const file = (rating, read, shelf) =>
    readServiceExport(
      `${head}1,Dune,Frank Herbert,9780441172719,${rating},600,${read},${shelf}`,
      "goodreads",
    ).incoming;
  const dune = (status, shelf, extra = {}, completedAt = "") =>
    make({
      kind: "book",
      title: "Dune",
      creator: "Frank Herbert",
      isbn: "9780441172719",
      metadata: { "Book Id": "1" },
      status,
      sync: shelf ? { goodreads: { value: null, at: today, shelf, completedAt } } : undefined,
      ...extra,
    });
  const run = (item, incoming, choice) => {
    const shelfPlan = planImport([item], incoming, "goodreads");
    const choices = choice ? { [shelfKey(item.id)]: choice } : {};
    const [result] = applyImport([item], shelfPlan, choices, "goodreads", today).items;
    return {
      shelves: shelfPlan.shelves,
      result,
      left: outgoing([result], "goodreads").send.length,
    };
  };

  // Marked read on Goodreads without a rating: shown, taken, and never sent back.
  let r = run(dune("planned", "planned"), file(0, "2026/12/20", "read"));
  assert.equal(r.shelves[0].suggested, "theirs");
  assert.equal(r.shelves[0].conflict, false);
  assert.deepEqual([r.result.status, r.result.completedAt, r.left], ["finished", "2026-12-20", 0]);
  // Keeping yours instead is honest: it goes out with the next file.
  r = run(dune("planned", "planned"), file(0, "2026/12/20", "read"), "mine");
  assert.deepEqual([r.result.status, r.left], ["planned", 1]);

  // Read and rated there: the finish date comes too.
  r = run(dune("planned", "planned"), file(5, "2026/12/20", "read"));
  assert.deepEqual(
    [r.result.score, r.result.status, r.result.completedAt, r.left],
    [100, "finished", "2026-12-20", 0],
  );
  // A missing date here is filled in, a missing date there never erases yours.
  r = run(dune("finished", "finished"), file(0, "2026/12/20", "read"));
  assert.deepEqual([r.result.completedAt, r.left], ["2026-12-20", 0]);
  const dated = dune("finished", "finished", { completedAt: "2026-12-01" });
  r = run(dated, file(0, "", "read"));
  assert.deepEqual([r.shelves.length, r.result.completedAt, r.left], [0, "2026-12-01", 1]);
  // Once sent, it isn't sent again just because Goodreads leaves the date out.
  const [sentOnce] = markSent([r.result], new Set([dated.id]), "goodreads", today);
  assert.equal(run(sentOnce, file(0, "", "read")).left, 0);

  // Changed only here: yours is kept and goes out.
  r = run(dune("progress", "planned"), file(0, "", "to-read"));
  assert.deepEqual([r.shelves[0].suggested, r.result.status, r.left], ["mine", "progress", 1]);
  // No earlier record, or both moved: flagged, suggesting whichever is further along.
  r = run(dune("planned", null), file(0, "", "read"));
  assert.deepEqual([r.shelves[0].conflict, r.shelves[0].suggested], [true, "theirs"]);
  r = run(dune("finished", "planned"), file(0, "", "currently-reading"));
  assert.deepEqual([r.shelves[0].conflict, r.shelves[0].suggested], [true, "mine"]);

  // "On hold" and "Stopped" settle after one round trip and stay as they are here.
  for (const status of ["paused", "dropped"]) {
    let item = dune(status, "progress");
    assert.equal(outgoing([item], "goodreads").send.length, 1);
    const { csv } = goodreadsExport([item]).files[0];
    [item] = markSent([item], new Set([item.id]), "goodreads", today);
    r = run(item, readServiceExport(csv, "goodreads").incoming);
    assert.deepEqual([r.shelves.length, r.result.status, r.left], [0, status, 0]);
  }

  // A shelf edited while the file was being reviewed is never overwritten.
  const reviewed = dune("planned", "planned");
  const stale = planImport([reviewed], file(0, "", "read"), "goodreads");
  assert.throws(
    () => applyImport([{ ...reviewed, status: "progress" }], stale, {}, "goodreads", today),
    /changed while you were reviewing/,
  );
  // Without a shelf column, a rating is the only sign a book was read, and the
  // shelf recorded at the last sync is left alone.
  const plain = readServiceExport(
    "Book Id,Title,Author,My Rating\n1,Dune,Frank Herbert,4",
    "goodreads",
  );
  r = run(dune("progress", "progress"), plain.incoming);
  assert.deepEqual([r.shelves.length, r.result.status, r.result.score], [0, "finished", 80]);
  assert.equal(r.result.sync.goodreads.shelf, "progress");

  // An unknown page count or one unusable row doesn't stop the others.
  const mixed = readServiceExport(
    `${head}1,Dune,Frank Herbert,,4,0,,read\n2,Bad,Someone,,9,100,,read\n3,Emma,Jane Austen,,5,400,,read`,
    "goodreads",
  );
  assert.deepEqual([mixed.incoming.length, mixed.errors.length], [2, 1]);
}

// A Criticker rating still finishes a film, with its watched date when given.
{
  const film = {
    ...fromCriticker,
    score: null,
    status: "planned",
    sourceRating: "",
    source: "Manual",
  };
  const text =
    "Rating, Film Name, Year, Date Rated, Date Watched, URL, IMDB ID\n91,Parasite,2019,20 Nov 2026,18 Nov 2026,,tt6751668";
  const watched = readServiceExport(text, "criticker").incoming;
  const seenPlan = planImport([film], watched, "criticker");
  const [done] = applyImport([film], seenPlan, { [film.id]: "theirs" }, "criticker", today).items;
  assert.deepEqual([done.score, done.status, done.completedAt], [91, "finished", "2026-11-18"]);
}

console.log("PASS: Goodreads shelves and finish dates are reviewed, settle, and are never undone.");
console.log(
  "PASS: service values and bases, real export formats, matching by ID, ISBN or title, three-way decisions with dates, applying choices, and what goes out next.",
);
