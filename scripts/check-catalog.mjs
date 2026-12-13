import assert from "node:assert/strict";
import { searchCatalog, resolveHit, searchLibrary, existingHit } from "../lib/catalog.ts";
import { mediaSchema } from "../lib/media.ts";

const signal = new AbortController().signal;
const requests = [];
function mock(key, ...responses) {
  return {
    key,
    signal,
    request: async (url, options) => {
      assert.equal(options.signal, signal);
      assert.equal(options.referrerPolicy, "no-referrer");
      requests.push({ url, headers: options.headers });
      const body = responses.shift();
      assert.ok(body);
      return new Response(JSON.stringify(body));
    },
  };
}
const books = mock(
  "local-token",
  {
    docs: [
      {
        title: "An Island",
        author_name: ["A. Author"],
        key: "/works/OL1W",
        cover_edition_key: "OL2M",
        first_publish_year: 2001,
        cover_i: 123,
      },
      { title: "Other", cover_edition_key: "invalid/path" },
    ],
  },
  { isbn_13: ["9781234567890"], number_of_pages: 298 },
);
const hits = await searchCatalog("Island & sea", true, books);
assert.equal(requests.length, 1);
assert.equal(new URL(requests[0].url).searchParams.get("q"), "Island & sea");
assert.equal(hits[0].item.isbn, "");
const book = mediaSchema.parse(await resolveHit(hits[0], books));
assert.equal(book.pageCount, 298);
assert.equal(book.isbn, "9781234567890");
assert.match(requests[1].url, /books\/OL2M\.json$/);
assert.equal((await resolveHit(hits[1], books)).isbn, "");
assert.equal(requests.length, 2);
assert.ok(!JSON.stringify(requests).includes("local-token"));
assert.equal(searchLibrary([book], "2001 author island")[0].id, book.id);
assert.equal(searchLibrary([book], book.isbn)[0].id, book.id);
assert.equal(searchLibrary([{ ...book, notes: "secret" }], "secret").length, 0);
assert.equal(existingHit([book], { ...book, title: "Alternative" }).id, book.id);
const wiki = mock(
  "",
  {
    search: [
      { id: "Q1", label: "Example", description: "2021 American film" },
      { id: "Q2", label: "Example", description: "film director" },
      { id: "Q3", label: "Example", description: "2020 television series" },
    ],
  },
  { entities: { Q1: { claims: { P345: [{ mainsnak: { datavalue: { value: "tt1234567" } } }] } } } },
);
const results = await searchCatalog("Example", false, wiki);
assert.deepEqual(
  results.map((r) => r.item.kind),
  ["movie", "tv"],
);
const movie = mediaSchema.parse(await resolveHit(results[0], wiki));
assert.equal(movie.sourceId, "tt1234567");
assert.equal(movie.year, "2021");
assert.equal(existingHit([movie], results[1].item), undefined);
assert.match(requests.at(-1).url, /wikidata\.org.*ids=Q1/);
const key = "k".repeat(50);
const tmdb = mock(
  key,
  {
    results: [
      { media_type: "person", id: 9, name: "Person" },
      {
        media_type: "tv",
        id: 13,
        name: "Show",
        poster_path: "/poster.jpg",
        first_air_date: "2022-04-10",
      },
    ],
  },
  { imdb_id: "tt0000100" },
);
const [show] = await searchCatalog("Show", false, tmdb);
assert.equal(show.item.kind, "tv");
assert.equal(show.item.year, "2022");
assert.match(show.item.coverUrl, /w500\/poster\.jpg$/);
assert.equal((await resolveHit(show, tmdb)).sourceId, "tt0000100");
assert.match(requests.at(-1).url, /\/tv\/13\/external_ids$/);
assert.equal(requests.at(-1).headers.Authorization, "Bearer " + key);
assert.ok(!requests.at(-1).url.includes(key));
await searchCatalog("Other", false, mock("short", { results: [] }));
assert.equal(new URL(requests.at(-1).url).searchParams.get("api_key"), "short");
assert.deepEqual(await searchCatalog("   ", true, mock("")), []);
await assert.rejects(
  searchCatalog("Error", false, {
    key: "",
    signal,
    request: async () => new Response(null, { status: 503 }),
  }),
  /503/,
);
