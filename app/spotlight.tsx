import { useState, type MouseEvent } from "react";
import { Pin, Search, Settings2, Check } from "lucide-react";
import { getPageCount, readingFraction } from "../lib/bookshelf.mjs";
import { type Media, typeNames } from "../lib/media";
import { type InProgress } from "../lib/home";
import { episodeSummary } from "../lib/episodes.mjs";
import { searchLibrary } from "../lib/catalog";
import { clothFor } from "../lib/cloth.mjs";
import { useHub } from "./hub-context";
import Modal from "./modal";
import MediaThumbnail from "./media-thumbnail";
import "./spotlight.css";

type Props = {
  items: Media[];
  current: InProgress[];
  pinned: Media[];
  loading: boolean;
  disabled: boolean;
  onTools: () => void;
  onOpen: (item: Media, event: MouseEvent<HTMLElement>) => void;
  onPin: (item: Media) => Promise<Media>;
};

function insight(current: InProgress[], items: Media[]) {
  for (const { item } of current) {
    if (item.kind === "book") {
      const total = getPageCount(item),
        fraction = readingFraction(item);
      if (total && fraction !== null && fraction < 1) {
        const left = Math.max(1, Math.round(total * (1 - fraction)));
        return (
          <>
            {left.toLocaleString()} {left === 1 ? "page" : "pages"} left in <em>{item.title}</em>.
          </>
        );
      }
    }
    const episode = item.kind === "tv" && episodeSummary(item);
    if (episode && episode.next)
      return (
        <>
          Up next in <em>{item.title}</em> · Season {episode.season}, episode {episode.next}.
        </>
      );
  }
  if (current.length)
    return (
      <>
        Pick up where you left off with <em>{current[0].item.title}</em>.
      </>
    );
  const count = items.filter((i) => i.status === "planned").length;
  return count ? (
    <>
      {count} {count === 1 ? "title is" : "titles are"} waiting in your queue.
    </>
  ) : (
    <>Find your next story or log a favorite.</>
  );
}
export default function Spotlight({
  items,
  current,
  pinned,
  loading,
  disabled,
  onOpen,
  onTools,
  onPin,
}: Props) {
  const { log } = useHub();
  const [failed, setFailed] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const active = current.map((e) => e.item);
  const pool = loading ? [] : [...active, ...pinned];
  const book = pool.find((i) => i.kind === "book");
  const screen =
    pool.find((i) => i.kind !== "book" && i.backdropUrl) || pool.find((i) => i.kind !== "book");
  const feature =
    book || screen || (!loading && items.find((i) => i.priority && i.status === "planned"));
  const back = screen?.backdropUrl;
  const hour = new Date().getHours();
  const progress = feature ? current.find((e) => e.item === feature)?.fraction : null;
  async function pin(item: Media) {
    setError("");
    setBusy(true);
    try {
      await onPin({ ...item, pinned: !item.pinned });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <header className="spotlight">
        <div className="scenery" aria-hidden="true" />
        {back && /^https:\/\//i.test(back) && back !== failed && (
          <img key={back} className="still" src={back} alt="" onError={() => setFailed(back)} />
        )}
        {feature && (
          <div
            className="light-leak"
            aria-hidden="true"
            style={{ background: "var(--cloth-" + clothFor(feature.title) + ")" }}
          />
        )}
        <div className="spotlight-copy">
          <span className="collection-eyebrow">
            {new Date().toLocaleDateString("en-US", {
              weekday: "long",
              month: "long",
              day: "numeric",
            })}
          </span>
          <h1>
            Good {hour < 5 || hour >= 18 ? "evening" : hour < 12 ? "morning" : "afternoon"}
            <span className="home-dot">.</span>
          </h1>
          <p>{loading ? "Opening your library…" : insight(current, items)}</p>
          <button type="button" className="log-launch" disabled={disabled} onClick={() => log()}>
            <Search size={18} />
            <span>Find a book, movie or show</span>
            <kbd>/</kbd>
          </button>
        </div>
        {feature && (
          <button
            className={"feature-jacket" + (feature.kind === "book" ? " bound" : "")}
            onClick={(e) => onOpen(feature, e)}
            aria-label={"Open featured title " + feature.title}
          >
            <MediaThumbnail item={feature} key={feature.id} />
            {progress != null && (
              <span className="feature-progress">
                <i style={{ width: progress * 100 + "%" }} />
              </span>
            )}
          </button>
        )}
      </header>
      <div className="spotlight-tools">
        <span>
          {!loading && items.length > 0 && (
            <>
              {current.length} in progress · {items.filter((i) => i.status === "planned").length} in
              queue
            </>
          )}
        </span>
        <button
          className="home-link"
          disabled={disabled || !items.length}
          onClick={() => {
            setQuery("");
            setError("");
            setChoosing(true);
          }}
        >
          <Pin size={14} />
          {pinned.length ? "Edit pins" : "Pin favorites"}
        </button>
        <button className="home-link" onClick={onTools}>
          <Settings2 size={15} />
          Library tools
        </button>
      </div>
      {choosing && (
        <Modal
          title="Pin favorites to Home"
          onClose={() => {
            if (!busy) setChoosing(false);
          }}
        >
          <div className="editor-body">
            <input
              type="search"
              aria-label="Find a favorite"
              data-log-focus
              value={query}
              placeholder="Search your titles"
              onChange={(e) => setQuery(e.target.value)}
            />
            <p role="status" className="form-hint">
              {busy ? "Saving…" : pinned.length + " pinned"}
            </p>
            {error && <p role="alert">{error}</p>}
            <div className="log-results">
              {searchLibrary(items, query)
                .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
                .map((item) => (
                  <button
                    key={item.id}
                    className="log-result"
                    disabled={busy}
                    aria-pressed={!!item.pinned}
                    onClick={() => pin(item)}
                  >
                    <span className="log-art">
                      <MediaThumbnail item={item} />
                    </span>
                    <span className="log-copy">
                      <strong>{item.title}</strong>
                      <small>
                        {[typeNames[item.kind], item.creator, item.year]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </span>
                    {item.pinned ? <Check size={17} /> : <Pin size={16} />}
                  </button>
                ))}
            </div>
            <button className="primary" disabled={busy} onClick={() => setChoosing(false)}>
              Done
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
