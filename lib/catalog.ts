import { blankMedia, sameMedia, type Media } from "./media.ts";
import { normalizeText } from "./normalize.mjs";
import type { Fetch } from "./metadata.ts";

export function searchLibrary(items: Media[], query: string) {
  const words = query.trim().split(/\s+/).map(normalizeText).filter(Boolean);
  return items
    .filter((i) => {
      const haystack = normalizeText(
        [i.title, i.creator, i.year, i.series, i.isbn, i.sourceId].join(" "),
      );
      return words.every((w) => haystack.includes(w));
    })
    .sort((a, b) => {
      const rank = (i: Media) =>
        normalizeText(i.title) === normalizeText(query)
          ? 0
          : i.status === "progress"
            ? 1
            : i.status === "planned"
              ? 2
              : 3;
      return (
        rank(a) - rank(b) || (b.activityAt || b.addedAt).localeCompare(a.activityAt || a.addedAt)
      );
    });
}

export type Hit = {
  item: Media;
  description?: string;
  tmdb?: number;
  wikidata?: string;
  edition?: string;
};
export function existingHit(items: Media[], item: Media) {
  return (
    items.find(
      (i) =>
        i.kind === item.kind &&
        ((item.sourceId && i.sourceId === item.sourceId) ||
          (item.isbn && i.isbn === item.isbn) ||
          (item.sourceUrl && i.sourceUrl === item.sourceUrl)),
    ) || items.find((i) => sameMedia(i, item))
  );
}

type Options = { key: string; signal: AbortSignal; request?: Fetch };
const tmdb = "https://api.themoviedb.org/3/";
const wiki = "https://www.wikidata.org/w/api.php?format=json&origin=*&";
const open = "https://openlibrary.org/";
async function read<T>(url: string, { key, signal, request = fetch }: Options): Promise<T> {
  const headers: Record<string, string> = {};
  if (url.startsWith(tmdb) && key) {
    if (key.length > 40) headers.Authorization = "Bearer " + key;
    else url += (url.includes("?") ? "&" : "?") + "api_key=" + encodeURIComponent(key);
  }
  const response = await request(url, { headers, signal, referrerPolicy: "no-referrer" });
  if (!response.ok) throw new Error("Catalog unavailable (" + response.status + ").");
  return response.json();
}

type Book = {
  title: string;
  author_name?: string[];
  cover_i?: number;
  first_publish_year?: number;
  key?: string;
  cover_edition_key?: string;
};
type Screen = {
  id: number;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  media_type: string;
  poster_path?: string;
  backdrop_path?: string;
};
type Entity = { id: string; label: string; description?: string };
const poster = (path: string | undefined, size: string) =>
  path && /^\/[\w.-]+$/.test(path) ? "https://image.tmdb.org/t/p/" + size + path : "";

export async function searchCatalog(
  query: string,
  books: boolean,
  options: Options,
): Promise<Hit[]> {
  const q = encodeURIComponent(query.trim());
  if (!q) return [];
  if (books) {
    const fields = "key,title,author_name,first_publish_year,cover_i,cover_edition_key";
    const { docs } = await read<{ docs: Book[] }>(
      open + "search.json?limit=10&fields=" + fields + "&q=" + q,
      options,
    );
    return docs
      .filter((b) => b.title)
      .map((b) => ({
        item: {
          ...blankMedia(),
          title: b.title.slice(0, 500),
          creator: (b.author_name?.[0] || "").slice(0, 300),
          year: String(b.first_publish_year || ""),
          source: "Open Library",
          sourceUrl: b.key && /^\/works\/OL\d+W$/.test(b.key) ? open + b.key.slice(1) : "",
          coverUrl: b.cover_i
            ? "https://covers.openlibrary.org/b/id/" + Number(b.cover_i) + "-M.jpg"
            : "",
        },
        edition: b.cover_edition_key,
      }));
  }
  if (options.key) {
    const { results } = await read<{ results: Screen[] }>(
      tmdb + "search/multi?query=" + q,
      options,
    );
    return results
      .filter(
        (r) =>
          (r.media_type === "movie" || r.media_type === "tv") &&
          (r.title || r.name) &&
          Number.isInteger(r.id),
      )
      .slice(0, 10)
      .map((r) => ({
        item: {
          ...blankMedia(),
          kind: r.media_type === "tv" ? "tv" : "movie",
          title: (r.title || r.name || "").slice(0, 500),
          year: (r.release_date || r.first_air_date || "").slice(0, 4),
          source: "TMDB",
          sourceUrl: "https://www.themoviedb.org/" + r.media_type + "/" + r.id,
          coverUrl: poster(r.poster_path, "w500"),
          backdropUrl: poster(r.backdrop_path, "w1280"),
        },
        tmdb: r.id,
      }));
  }
  const { search } = await read<{ search: Entity[] }>(
    wiki + "action=wbsearchentities&language=en&limit=30&search=" + q,
    options,
  );
  return search
    .filter(
      (r) =>
        /^Q\d+$/.test(r.id) &&
        r.label &&
        /\b(film|movie|television series|tv series|television show|miniseries|anime series|tv show|web series|sitcom)\b/i.test(
          r.description || "",
        ) &&
        !/\b(director|actor|actress|producer|soundtrack|franchise|film series|writer|character)\b/i.test(
          r.description || "",
        ),
    )
    .slice(0, 10)
    .map((r) => ({
      item: {
        ...blankMedia(),
        title: r.label.slice(0, 500),
        kind: /\b(movie|film)\b/i.test(r.description || "") ? "movie" : "tv",
        year: r.description?.match(/\b(?:18|19|20)\d\d\b/)?.[0] || "",
        source: "Wikidata",
        sourceUrl: "https://www.wikidata.org/wiki/" + r.id,
      },
      description: r.description,
      wikidata: r.id,
    }));
}

// Only look up identifiers on the selected edition or screen title.
export async function resolveHit(hit: Hit, options: Options): Promise<Media> {
  const { item, tmdb: id, wikidata, edition } = hit;
  if (item.kind === "book" && edition && /^OL\d+M$/.test(edition)) {
    const data = await read<{ isbn_13?: string[]; isbn_10?: string[]; number_of_pages?: number }>(
      open + "books/" + edition + ".json",
      options,
    );
    const isbn = [...(data.isbn_13 || []), ...(data.isbn_10 || [])].find((s) =>
      /^(\d{13}|\d{9}[\dX])$/.test(s),
    );
    const pages = data.number_of_pages;
    return {
      ...item,
      isbn: isbn || "",
      pageCount:
        pages && Number.isInteger(pages) && pages > 0 && pages <= 30000 ? pages : undefined,
    };
  }
  let imdb: string | undefined;
  if (id && options.key) {
    const data = await read<{ imdb_id?: string }>(
      tmdb + item.kind + "/" + id + "/external_ids",
      options,
    );
    imdb = data.imdb_id;
  } else if (wikidata && /^Q\d+$/.test(wikidata)) {
    type Claims = { P345?: { mainsnak?: { datavalue?: { value?: string } } }[] };
    const data = await read<{ entities: Record<string, { claims?: Claims }> }>(
      wiki + "action=wbgetentities&props=claims&ids=" + wikidata,
      options,
    );
    imdb = data.entities[wikidata]?.claims?.P345?.[0]?.mainsnak?.datavalue?.value;
  }
  return imdb && /^tt\d+$/.test(imdb) ? { ...item, sourceId: imdb } : item;
}
