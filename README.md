# Shelf & Screen

A personal library for books, movies and TV, rated on one 0–100 scale.

It is a static web page with no server of its own. The page contains no library
data: your library is one JSON file that you keep, either in a private GitHub
repository or in your browser.

## What it does

- Home with one-step page and episode updates, personalized queue picks, upcoming
  releases, recent finishes and your highest-rated titles.
- A shared **Log** action and a **Diary** with monthly activity across formats.
- Bookshelves with spines sized by page count, plus movie and TV poster galleries.
- One overall score per show, optional season history, and an episode tracker.
- A queue of recommendations, with who recommended each title and why.
- A searchable, sortable overview of everything.
- Imports from Goodreads, Criticker, and any CSV or TSV with column matching.
- Exports for Goodreads and Criticker, a spreadsheet CSV, and a full JSON backup.

## Logging a title

Choose **Log** or press `/` outside an input to search your library. Select a
book to record your page or percent, or choose **Finish & rate**. For a film,
select the title, enter a score and save. A blank score leaves it unrated.
Zero is a valid score. You can also start a title or save a new one for later.

Search is local until you choose an online catalog. **Books** sends your query
to Open Library. **Movies & TV** uses Wikidata, or TMDB when you have set a key.
Selecting an online result can fetch identifiers for the edition or screen title.
Check the edition and page count in the editor. Artwork requests go directly to
the image host. If a lookup fails, you can add the title manually.

Quick log saves offer a short **Undo** window. The diary keeps dated progress,
finishes, rating changes, rereads and rewatches. Use **Log reread** or **Log
rewatch** to keep the first finish date. Rating-only dates do not count toward
monthly or annual finishes. Older libraries can be opened without conversion.
New entries can include `activityAt` and `diary`. Use the full JSON backup to
preserve this history.

## Exploring your collection

- Choose **Pin favorites** on Home to keep titles within reach. Home uses artwork
  from current and pinned titles when available.
- When rating a title, try **Help me decide** to compare it with titles you
  have already rated. You can change the suggested score before saving.
- Open **Stats** (under **Library** on mobile) to explore activity, ratings,
  and trends. Select a day or a chart bar to see the titles behind it.
  Reading pace needs progress on at least two different dates.
- Switch between spines, covers, and a list on the bookshelf. View and wood
  finish are saved on this device. Sort the full shelf by series to see gaps
  between numbered volumes. Dashed spines are placeholders only.
- In Queue, clear filters and select **My order · rearrange**. Drag by the
  handle or use the arrow buttons. Pins and custom order are stored as optional
  `pinned` and `queueOrder` fields in the library.

After this version loads, the site can offer a refresh when it detects a newer
release. Finish saving your edits before refreshing.

## Where the library is kept

Choose this from the storage button at the top right of the page.

**A GitHub repository (recommended).** The library is a single file, `library.json`
by default, in a private repository you own. Every device that has the access token
sees the same library, and each save is a commit, so the repository's history shows
every change and lets you restore an older version.

1. Create a private repository to hold the file.
2. Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new)
   limited to **only that repository**, with the repository permission
   **Contents: Read and write**.
3. Open the storage button, enter the repository's owner and name, and paste the token.

The token is stored only in the browser you paste it into, and is sent only to
`api.github.com`. Treat it like a password: use a token restricted to the one
repository, and revoke it on GitHub if a device is lost.

If two devices edit different fields, the app merges the changes when it
retries the save. For conflicting edits to the same field you can compare both
values before choosing. Undo and delete stop if the title has changed. If
GitHub cannot be reached, the app can show the last copy it loaded and pauses
changes until it reconnects.

**This browser only.** The library stays in this browser. Clearing site data
erases it. Download a full backup regularly from **Home → Library tools → Export**.

## The library file

`library.json` is a JSON list with one entry per title — the same shape as the
"full backup" download. Field definitions and limits are in
[`lib/media.ts`](lib/media.ts). Artwork is a link stored on each title (`coverUrl`);
books with an ISBN fall back to an Open Library cover lookup.

Images load directly from the sites that host them (Open Library, TMDB, or
wherever a link you paste points), so those sites can see which images your
browser requests.

Book titles in Goodreads style ("Words of Radiance (The Stormlight Archive, #2)")
are stored as the plain title plus `series` and `seriesNumber`. `year` is the year
of first publication or release, not of a particular edition.

## Filling in details

In the editor, **Title & details → Fill in missing details** looks a title up in
open sources that need no account: Wikidata and Wikipedia for films and shows
(director or creator, running time, genres, a summary), and Open Library for books
(first-published year, genre, page count, a summary). It only fills empty fields,
and the result is shown in the editor for you to check before saving. Films and
shows are found by their IMDb ID; books by ISBN, then by title and author, and a
result for a different title is never used. The lookup sends the title, author,
ISBN or IMDb ID to those services. Summaries carry a link to their source.

Film and show **artwork** (a wide backdrop for the detail panel, and a poster for
titles without one) comes from TMDB, which needs your own free API key: add it
under the storage button → _Film and show artwork_. The key is kept only in that
browser and sent only to `api.themoviedb.org`. This product uses the TMDB API but
is not endorsed or certified by TMDB.

To do the same for a whole library file at once (set `TMDB_API_KEY` in the
environment to include artwork):

```
node scripts/backfill-library.mjs path/to/library.json [--goodreads goodreads_export.csv] [--write]
```

With a Goodreads export it also replaces edition years with original publication
years, and it splits series out of book titles. Without `--write` it only reports
what would change.

## Design tokens

Every colour, type size, weight, radius and shadow is a named token in
[`app/tokens.css`](app/tokens.css); screens use the names, never raw values.
Titles of pages, books, films and shows are set in Newsreader; the interface in
DM Sans. Both fonts are bundled with the site rather than loaded from a font
service. Titles with no artwork get a drawn cover (`app/generated-cover.tsx`).

## Service exports

Export → Goodreads or Criticker downloads a CSV to upload on that service's import
page. It is a one-way file transfer, not account sync, and it never changes the
library. Notes are only included when "include my notes" is ticked, because reviews
may be public on those services. Rules live in
[`lib/service-exports.ts`](lib/service-exports.ts) and are checked by
`scripts/check-service-exports.mjs`.

- **Goodreads:** the native library-export columns (`Book Id, Title, Author, ISBN,
ISBN13, My Rating, Date Read, Date Added, Bookshelves, Exclusive Shelf`, plus
  `My Review` with notes). Scores round to the nearest quarter star, from 1 to 5;
  unrated exports as 0. Up next / In progress / Finished map to to-read /
  currently-reading / read; On hold adds an `on-hold` shelf and Stopped a
  `did-not-finish` shelf. Goodreads needs an ISBN, so books without one are listed
  for attention and left out. Files hold at most 499 books, as Goodreads recommends
  fewer than 500. Importing can replace ratings already on Goodreads.
- **Criticker:** a header row, then IMDb ID, the exact 0–100 rating, an optional
  `YYYY-MM-DD` watched date and an optional minireview. Season IDs such as
  `tt8712204_s2` are kept. Unrated titles are left out, and titles with a missing or
  duplicate IMDb ID are listed for attention. Files stay within Criticker's
  5,000-line limit, counting multi-line reviews. Criticker skips ratings it already
  has, so changes to existing ratings must be made there.

## Syncing with Goodreads and Criticker

Open **Home → Library tools → Sync** or use **Sync** in All titles.
Transfers use files and require your review.

1. **Bring in ratings.** Open an export from the service. Review the differences
   and choose which score to keep. If both sides changed, the app suggests the
   more recent rating when both dates are known. You can add missing titles.
   For Goodreads, shelves and finish dates are compared the same way and decided
   separately from ratings. "On hold" and "Stopped" count as matching the shelf they
   are sent to, and a finish date missing there never erases yours. Rows that can't
   be read are listed and skipped.
2. **Send your changes.** Review new or changed ratings, plus Goodreads shelf and
   finish-date changes. Your original score stays on the 0–100 scale. Download
   the file, import it on the service and then mark the transfer complete.
   Books missing an ISBN and existing Criticker ratings appear separately for
   manual updates. A download alone never marks a change as sent.

Titles imported from Goodreads or Criticker before syncing existed start from the
rating they were imported with. Changing a rating in the app records the date, so
later syncs can compare. Rules are in [`lib/sync.ts`](lib/sync.ts).

## Development

Requires Node.js 22.18 or newer.

```
npm install
npm run dev        # local preview at http://localhost:5173
npm test           # every scripts/check-*.mjs
npm run typecheck
npm run build      # static site in dist/
npm run format     # Prettier
```

Layout:

- `app/` — the screens (React).
- `lib/` — the rules, with no screen code: validation and import/export
  (`media.ts`, `service-exports.ts`), library changes (`library.ts`), storage
  (`storage.ts`), and the sorting and grouping behind each screen.
- `scripts/` — the checks run by `npm test`.

## Publishing

Pushing to `main` runs the checks and publishes `dist/` to GitHub Pages through
[`.github/workflows/publish.yml`](.github/workflows/publish.yml). In the
repository's settings, set **Pages → Source** to **GitHub Actions** once.

The build uses relative paths, so the same `dist/` folder also works on any other
static host or under any address.
