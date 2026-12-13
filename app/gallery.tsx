import { Bookmark, Download, Plus, Search, Upload, X } from "lucide-react";
import { statusNames, type Media } from "../lib/media";
import { tvGroupYear } from "../lib/tv-gallery.mjs";
import type { TVGroup } from "../lib/tv-guide.mjs";
import MediaThumbnail from "./media-thumbnail";

type Actions = {
  loading: boolean;
  error: string;
  tv: boolean;
  onImport: () => void;
  onExport: () => void;
  onAdd: () => void;
};
export function GalleryActions({ loading, error, tv, onImport, onExport, onAdd }: Actions) {
  const disabled = loading || !!error;
  return (
    <div className="mg-actions">
      <button
        className="bs-icon"
        disabled={disabled}
        onClick={onImport}
        aria-label="Import library"
        title="Import library"
      >
        <Upload size={17} />
      </button>
      <button
        className="bs-icon"
        disabled={disabled}
        onClick={onExport}
        aria-label="Export library"
        title="Export library"
      >
        <Download size={17} />
      </button>
      <button className="bs-add" disabled={disabled} onClick={onAdd}>
        <Plus size={16} />
        {tv ? "Add show" : "Add movie"}
      </button>
    </div>
  );
}

type Controls = {
  tv: boolean;
  query: string;
  setQuery: (q: string) => void;
  status: string;
  setStatus: (s: string) => void;
  sort: string;
  setSort: (s: string) => void;
};
export function GalleryControls({
  tv,
  query,
  setQuery,
  status,
  setStatus,
  sort,
  setSort,
}: Controls) {
  const kind = tv ? "TV shows" : "movies";
  return (
    <div className="mg-controls">
      <label className="mg-search">
        <Search size={17} />
        <input
          aria-label={"Search " + kind}
          value={query}
          placeholder={tv ? "Find a show, creator, or note…" : "Find a film, director, or note…"}
          onChange={(event) => setQuery(event.target.value)}
        />
        {query && (
          <button aria-label="Clear search" onClick={() => setQuery("")}>
            <X size={16} />
          </button>
        )}
      </label>
      <label>
        <span className="sr-only">Filter {kind}</span>
        <select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="all">{tv ? "All shows" : "All movies"}</option>
          <option value="planned">Up next</option>
          <option value="finished">Watched</option>
          <option value="progress">{tv ? "Watching" : "In progress"}</option>
          <option value="paused">On hold</option>
          <option value="dropped">Stopped</option>
          <option value="unrated">Unrated</option>
          {tv && <option value="upcoming">Tracked releases</option>}
        </select>
      </label>
      <label>
        <span className="sr-only">Sort {kind}</span>
        <select value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="score">Highest rated</option>
          <option value="year">Newest releases</option>
          <option value="oldest">Oldest releases</option>
          <option value="title">Title A–Z</option>
          <option value="recent">Recently added</option>
          {tv && <option value="release">Next release date</option>}
        </select>
      </label>
    </div>
  );
}

export function PosterCard({
  item,
  group,
  open,
}: {
  item: Media;
  group?: TVGroup;
  open: () => void;
}) {
  const name = group?.title || item.title;
  const year = group ? tvGroupYear(group) : item.year;
  return (
    <button
      className="mg-card"
      data-media-id={group?.entries[0]?.id || item.id}
      onClick={open}
      aria-haspopup="dialog"
      aria-label={"View " + name}
      title={name}
    >
      <span className="mg-poster">
        <MediaThumbnail item={item} group={group} />
        {item.priority && (
          <span className="mg-priority" title="Top of my list">
            <Bookmark size={13} fill="currentColor" />
          </span>
        )}
        <span className={item.score === null ? "mg-rating mg-unrated" : "mg-rating"}>
          {item.score === null ? (
            "Unrated"
          ) : (
            <>
              {item.score}
              <small>/100</small>
            </>
          )}
        </span>
        <span className="mg-edit-hint">View {group ? "show" : "film"} &amp; notes</span>
      </span>
      <span className="mg-title">{name}</span>
      <span className="mg-meta">
        {year || "Year unknown"}
        <span>·</span>
        {item.status === "finished" ? "Watched" : statusNames[item.status]}
      </span>
    </button>
  );
}
