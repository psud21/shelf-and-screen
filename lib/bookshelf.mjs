import { clothFor } from "./cloth.mjs";
import { compareValues, normalizeText } from "./normalize.mjs";

/** @typedef {import('./media').Media} Media */

/** @param {Media} book @returns {number | null} */
export function getPageCount(book) {
  const raw =
    book.pageCount !== undefined
      ? book.pageCount
      : (book.metadata?.["Number of Pages"] ??
        book.progress
          ?.match(/(?:page|p\.)\s*\d[\d,]*\s*(?:of|\/)\s*(\d[\d,]*)/i)?.[1]
          ?.replaceAll(",", ""));
  if (raw === "" || raw === null || raw === undefined) return null;
  const pages = Number(raw);
  return Number.isInteger(pages) && pages > 0 && pages <= 30000 ? pages : null;
}

/** @param {Media} book @returns {number | null} */
export function readingFraction(book) {
  if (book.status !== "progress") return null;
  const percent = book.progress.match(/(\d+(?:\.\d+)?)\s*%/);
  if (percent) return Math.min(1, Math.max(0, Number(percent[1]) / 100));
  const ratio = book.progress.match(/(\d[\d,]*)\s*(?:of|\/)\s*(\d[\d,]*)/i);
  if (ratio) {
    const total = Number(ratio[2].replaceAll(",", ""));
    if (total > 0) return Math.min(1, Number(ratio[1].replaceAll(",", "")) / total);
  }
  const page = book.progress.match(/(?:page|p\.)\s*(\d[\d,]*)/i);
  const total = getPageCount(book);
  return page && total ? Math.min(1, Number(page[1].replaceAll(",", "")) / total) : null;
}

/** Compact shelf label; complete titles remain in accessible labels and details. */
export function spineTitle(title) {
  const withoutSeries = title.replace(/\s+\([^)]*\)\s*$/, "").trim();
  const subtitle = withoutSeries.indexOf(":");
  const main =
    withoutSeries.length > 48 && subtitle >= 8
      ? withoutSeries.slice(0, subtitle).trim()
      : withoutSeries;
  return main || title;
}

/**
 * How a book looks on the shelf. Colour is a bookcloth chosen by title, so the
 * shelf reads as a real shelf; the rating sits on a label at the foot.
 * @param {Media} book
 */
export function spineAppearance(book) {
  const pages = getPageCount(book);
  const height = pages === null ? 198 : Math.round(148 + (Math.min(pages, 1400) / 1400) * 132);
  const baseWidth = pages !== null && pages > 800 ? 44 : pages !== null && pages < 220 ? 34 : 38;
  // Room for the title between the gilt rules, the Kindle mark and the rating label.
  const columns = Math.ceil((spineTitle(book.title).length * 7.4) / Math.max(90, height - 78));
  return {
    height,
    width: Math.max(baseWidth, Math.min(100, columns * 16 + 12)),
    color: `var(--cloth-${clothFor(book.title)})`,
    ink: "var(--gold-pale)",
    fraction: readingFraction(book),
  };
}

/** @typedef {Media & {missingVolume?: string}} Slot */
/** Insert display-only gaps between known integer volumes. An absent book
 * is never a media record and must never be opened or exported.
 * @param {Media[]} books @returns {Slot[]} */
export function seriesSlots(books) {
  /** @type {Slot[]} */
  const slots = [];
  for (let index = 0; index < books.length; index++) {
    const item = books[index],
      previous = books[index - 1];
    const n = Number(item.seriesNumber),
      prev = Number(previous?.seriesNumber);
    if (
      previous &&
      item.series &&
      normalizeText(item.series) === normalizeText(previous.series) &&
      Number.isSafeInteger(n) &&
      Number.isSafeInteger(prev) &&
      prev > 0 &&
      n > prev + 1
    ) {
      const volume = prev + 2 === n ? String(prev + 1) : prev + 1 + "–" + (n - 1);
      slots.push({
        ...item,
        id: "gap-" + item.id,
        title: "#" + volume,
        missingVolume: volume,
        status: "planned",
        score: null,
        pageCount: null,
      });
    }
    slots.push(item);
  }
  return slots;
}

/** Pack variable-width spines into rails without overflow, including on phones.
 * @param {Slot[]} books @param {number} width @returns {Slot[][]} */
export function packShelves(books, width) {
  const capacity = Math.max(44, width - 40);
  /** @type {Slot[][]} */
  const rows = [];
  /** @type {Slot[]} */
  let row = [];
  let used = 0;
  for (const book of books) {
    const space = spineAppearance(book).width + (row.length ? 5 : 0);
    if (row.length && used + space > capacity) {
      rows.push(row);
      row = [];
      used = 0;
    }
    used += spineAppearance(book).width + (row.length ? 5 : 0);
    row.push(book);
  }
  if (row.length) rows.push(row);
  return rows;
}

/** @param {Media[]} books @param {'date'|'score'|'pages'|'genre'|'series'} sort @param {boolean} ascending */
export function sortBooks(books, sort, ascending = false) {
  if (sort === "series") {
    const volume = (book) => (Number(book.seriesNumber) > 0 ? Number(book.seriesNumber) : null);
    return [...books].sort(
      (a, b) =>
        compareValues(normalizeText(a.series), normalizeText(b.series), ascending) ||
        compareValues(volume(a), volume(b)) ||
        a.title.localeCompare(b.title),
    );
  }
  const value = (book) =>
    sort === "pages"
      ? getPageCount(book)
      : sort === "score"
        ? book.score
        : sort === "genre"
          ? book.genre
          : book.completedAt;
  return [...books].sort(
    (a, b) => compareValues(value(a), value(b), ascending) || a.title.localeCompare(b.title),
  );
}
