import { useMemo, useState } from "react";
import { Shuffle, BookOpen, ArrowUpRight } from "lucide-react";
import { type Media, typeNames } from "../lib/media";
import { diaryEntries, type Entry } from "../lib/activity";
import { yearHighlights, type suggestions } from "../lib/insights";
import { localToday } from "../lib/calendar-date.mjs";
import { useHub, ConnectButton } from "./hub-context";
import MediaNavigation from "./media-navigation";
import MediaThumbnail from "./media-thumbnail";
import { HomePlaceholder } from "./placeholders";

export function PersonalPicks({
  picks,
  onRotate,
}: {
  picks: ReturnType<typeof suggestions>;
  onRotate?: () => void;
}) {
  const { log, locked } = useHub();
  if (!picks.length) return null;
  return (
    <section className="home-section" aria-labelledby="picks">
      <div className="home-section-head diary-filters">
        <h2 id="picks">From your queue</h2>
        {onRotate && (
          <button className="home-link" onClick={onRotate}>
            <Shuffle size={15} />
            Pick again
          </button>
        )}
      </div>
      <div className="pick-grid" aria-live="polite">
        {picks.map(({ item, why }) => (
          <button key={item.id} disabled={locked} className="pick-card" onClick={() => log(item)}>
            <span className="log-art">
              <MediaThumbnail item={item} />
            </span>
            <span className="log-copy">
              <small>{why}</small>
              <strong>{item.title}</strong>
              <small>{item.creator || typeNames[item.kind]}</small>
            </span>
            <ArrowUpRight size={16} />
          </button>
        ))}
      </div>
    </section>
  );
}

function action(entry: Entry) {
  const book = entry.item.kind === "book";
  switch (entry.action) {
    case "finish":
      return book ? "Finished" : "Watched";
    case "repeat":
      return book ? "Reread" : "Rewatched";
    case "start":
      return book ? "Started reading" : "Started watching";
    case "rating":
      return "Rated";
    case "progress":
      return entry.detail || "Updated progress";
  }
}

type Props = {
  items: Media[];
  demo: boolean;
  connected: boolean;
  loading: boolean;
  error: string;
  onNavigate: (s: string) => void;
  onEdit: (item?: Media) => void;
  onRetry: () => void;
  onStart: () => void;
};
export default function Diary(props: Props) {
  const { items } = props;
  const entries = useMemo(() => diaryEntries(items), [items]);
  const years = [...new Set([localToday().slice(0, 4), ...entries.map((e) => e.date.slice(0, 4))])]
    .sort()
    .reverse();
  const [chosen, setChosen] = useState("");
  const year = years.includes(chosen) ? chosen : entries[0]?.date.slice(0, 4) || years[0];
  const [filter, setFilter] = useState("all");
  const [events, setEvents] = useState("all");
  const summary = useMemo(() => yearHighlights(items, year), [items, year]);
  const visible = entries.filter(
    (e) =>
      e.date.startsWith(year) &&
      (filter === "all" || filter === e.item.kind) &&
      (events === "all" ||
        (events === "finish"
          ? e.action === "finish" || e.action === "repeat"
          : events === "rating"
            ? e.action === "rating"
            : e.action === "progress" || e.action === "start")),
  );
  const peak = Math.max(1, ...summary.months);
  const { log, locked } = useHub();
  return (
    <div className="bookshelf-page home-page">
      <MediaNavigation current="diary" onNavigate={props.onNavigate} />
      <main className="home-main diary-main">
        <header className="home-heading">
          <div>
            <span className="collection-eyebrow">Your year in stories</span>
            <h1>
              Diary<span className="home-dot">.</span>
            </h1>
          </div>
          <div className="log-buttons">
            <select
              aria-label="Diary year"
              value={year}
              onChange={(e) => setChosen(e.target.value)}
            >
              {years.map((y) => (
                <option key={y}>{y}</option>
              ))}
            </select>
            <button className="secondary" onClick={() => props.onNavigate("stats")}>
              Statistics
            </button>
            <button className="primary" disabled={locked} onClick={() => log()}>
              <BookOpen size={16} />
              Log a title
            </button>
          </div>
        </header>
        {props.demo && !props.loading && (
          <div className="ov-sample">
            <span>Sample library</span>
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
        {props.loading ? (
          <HomePlaceholder />
        ) : (
          <>
            <section className="diary-year" aria-label="All formats this year">
              <div className="diary-summary">
                <span className="home-kind">{year} · All formats</span>
                <h2>
                  {summary.count} {summary.count === 1 ? "finish" : "finishes"}
                </h2>
                {summary.top && (
                  <p>
                    Highest rated · {summary.top.item.title}{" "}
                    <strong>{summary.top.score}/100</strong>
                  </p>
                )}
                {summary.creator && summary.creator[1] > 1 && (
                  <p>
                    Most frequent creator · {summary.creator[0]} ({summary.creator[1]})
                  </p>
                )}
                {summary.genres && (
                  <p>
                    Top genre · {summary.genres[0]} ({summary.genres[1]})
                  </p>
                )}
              </div>
              <div className="diary-months" aria-label="Monthly finishes">
                {summary.months.map((n, i) => {
                  const name = new Date(2024, i, 1).toLocaleDateString("en-US", { month: "short" });
                  return (
                    <div key={name} title={name + " · " + n + " finished"}>
                      <span>{n || ""}</span>
                      <i style={{ height: Math.max(2, (n / peak) * 70) + "px" }} />
                      <span>{name}</span>
                    </div>
                  );
                })}
              </div>
            </section>
            <div className="home-section-head">
              <h2>Activity</h2>
              <div className="log-buttons">
                <select
                  aria-label="Event type"
                  value={events}
                  onChange={(e) => setEvents(e.target.value)}
                >
                  <option value="all">All activity</option>
                  <option value="finish">Finishes</option>
                  <option value="rating">Ratings only</option>
                  <option value="progress">Progress</option>
                </select>
                <select
                  aria-label="Filter activity"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option value="all">All formats</option>
                  <option value="book">Books</option>
                  <option value="movie">Movies</option>
                  <option value="tv">TV</option>
                </select>
              </div>
            </div>
            {!visible.length && (
              <p className="diary-empty">
                No dated entries for this selection. Log a title or choose another year.
              </p>
            )}
            {visible.map((e, i) => {
              const date = new Date(e.date + "T12:00:00");
              return (
                <div key={e.item.id + "-" + i}>
                  {visible[i - 1]?.date.slice(0, 7) !== e.date.slice(0, 7) && (
                    <h3 className="diary-month">
                      {date.toLocaleDateString("en-US", { month: "long" })}
                    </h3>
                  )}
                  <button
                    className="log-result diary-row"
                    disabled={locked}
                    onClick={() => props.onEdit(e.item)}
                  >
                    <time dateTime={e.date}>
                      {date.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                    </time>
                    <span className="log-art">
                      <MediaThumbnail item={e.item} />
                    </span>
                    <span className="log-copy">
                      <strong>{e.item.title}</strong>
                      <small>
                        {typeNames[e.item.kind]} · {action(e)}
                      </small>
                    </span>
                    {e.score != null && (
                      <span className="diary-score">
                        {e.score}
                        <small>/100</small>
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
            <p className="diary-empty">
              Monthly totals include dated finishes, rereads and rewatches. Entries with only a
              rating date appear as “Rated”.
            </p>
          </>
        )}
      </main>
    </div>
  );
}
