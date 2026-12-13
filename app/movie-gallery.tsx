import MediaNavigation from "./media-navigation";

import { useMemo, useState } from "react";
import { ArrowUp, Clapperboard, Plus } from "lucide-react";
import { blankMedia, type Media } from "../lib/media";
import { movieRows, moviePosterFor } from "../lib/movie-gallery.mjs";
import "./movie-gallery.css";
import MovieDetail from "./movie-detail";
import { ConnectButton, StorageLabel } from "./hub-context";
import MediaThumbnail from "./media-thumbnail";
import { GalleryActions, GalleryControls, PosterCard } from "./gallery";
import { PosterPlaceholders } from "./placeholders";

type Props = {
  items: Media[];
  loading: boolean;
  error: string;
  demo: boolean;
  connected: boolean;
  onNavigate: (kind: string) => void;
  onEdit: (item: Media) => void;

  onImport: () => void;
  onExport: () => void;
  onStart: () => void;
  onRetry: () => void;
};
export default function MovieGallery(props: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState(""),
    [status, setStatus] = useState("all"),
    [sort, setSort] = useState("score");
  const movies = useMemo(() => props.items.filter((item) => item.kind === "movie"), [props.items]);
  const rows = useMemo(
    () => movieRows(movies, { query, status, sort }) as Media[],
    [movies, query, status, sort],
  );
  const rated = movies.filter((item) => item.score !== null);
  const average = rated.length
    ? Math.round(rated.reduce((sum, item) => sum + item.score!, 0) / rated.length)
    : null;
  const filtered = !!(query || status !== "all");
  const selected = movies.find((item) => item.id === selectedId),
    selectedIndex = rows.findIndex((item) => item.id === selectedId);
  const addMovie = () => props.onEdit({ ...blankMedia(), kind: "movie" });
  return (
    <div className="bookshelf-page movie-gallery-page">
      <MediaNavigation current="movie" onNavigate={props.onNavigate} />
      <main className="mg-main">
        <div className="mg-heading">
          <div>
            <span className="mg-eyebrow">THE SCREEN COLLECTION</span>
            <h1>Movies</h1>
            <p>
              {props.loading ? (
                "Opening your collection…"
              ) : (
                <>
                  {movies.length} films <span>·</span>{" "}
                  {movies.filter((item) => item.status === "finished").length} watched{" "}
                  {average !== null && (
                    <>
                      <span>·</span> {average}/100 average
                    </>
                  )}
                </>
              )}
            </p>
          </div>
          <GalleryActions {...props} onAdd={addMovie} tv={false} />{" "}
        </div>
        {props.demo && !props.loading && (
          <div className="mg-sample">
            <span>Sample library · edits stay in this demo.</span>
            {props.connected ? (
              <button onClick={props.onStart}>Open my library</button>
            ) : (
              <ConnectButton />
            )}
          </div>
        )}
        {props.error && (
          <div className="bs-error" role="alert">
            {props.error}
            <button onClick={props.onRetry}>Try again</button>
          </div>
        )}
        <div className="mg-toolbar">
          <GalleryControls tv={false} {...{ query, setQuery, status, setStatus, sort, setSort }} />
          <div className="mg-results">
            <span aria-live="polite">
              {props.loading
                ? "Loading…"
                : `${rows.length} ${rows.length === 1 ? "film" : "films"}${filtered ? ` of ${movies.length}` : " in your collection"}`}
            </span>
            {filtered ? (
              <button
                onClick={() => {
                  setQuery("");
                  setStatus("all");
                }}
              >
                Clear filters
              </button>
            ) : (
              <span>Choose a poster to step into the film</span>
            )}
          </div>
        </div>
        <section className="mg-grid" aria-label="Movie poster gallery" aria-busy={props.loading}>
          {props.loading ? (
            <PosterPlaceholders />
          ) : rows.length === 0 ? (
            <div className="mg-empty">
              <Clapperboard size={30} strokeWidth={1} />
              <h2>{filtered ? "No matching films" : "Make room for movie night"}</h2>
              <p>
                {filtered
                  ? "Try another search or change the filters."
                  : "Add a movie or import your watchlist."}
              </p>
              {filtered ? (
                <button
                  className="bs-edit"
                  onClick={() => {
                    setQuery("");
                    setStatus("all");
                  }}
                >
                  Show all movies
                </button>
              ) : (
                <button className="bs-add" onClick={addMovie}>
                  <Plus size={16} />
                  Add movie
                </button>
              )}
            </div>
          ) : (
            rows.map((item) => (
              <PosterCard key={item.id} item={item} open={() => setSelectedId(item.id)} />
            ))
          )}
        </section>
        {!props.loading && rows.length > 0 && (
          <div className="mg-end">
            <span>
              You’re all caught up · {rows.length} {rows.length === 1 ? "film" : "films"}
            </span>
            <button onClick={() => window.scrollTo({ top: 0, behavior: "instant" })}>
              Back to top <ArrowUp size={14} />
            </button>
          </div>
        )}
        <footer className="mg-footer">
          <span>{props.demo ? "Sample collection" : <StorageLabel />}</span>
          <a href="https://www.themoviedb.org/" target="_blank" rel="noreferrer">
            Poster artwork from TMDB
          </a>
        </footer>
      </main>
      {selected && (
        <MovieDetail
          item={selected}
          poster={<MediaThumbnail key={selected.id} item={selected} />}
          artwork={moviePosterFor(selected)}
          onClose={() => setSelectedId(null)}
          onEdit={() => {
            setSelectedId(null);
            props.onEdit(selected);
          }}
          onPrevious={
            selectedIndex > 0 ? () => setSelectedId(rows[selectedIndex - 1].id) : undefined
          }
          onNext={
            selectedIndex >= 0 && selectedIndex + 1 < rows.length
              ? () => setSelectedId(rows[selectedIndex + 1].id)
              : undefined
          }
        />
      )}
    </div>
  );
}
