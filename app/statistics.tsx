import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, CalendarDays, ChevronDown } from "lucide-react";
import { calendar, meanScore, statsFor, type Group } from "../lib/statistics";
import { localToday } from "../lib/calendar-date.mjs";
import { type Media, typeNames } from "../lib/media";
import { type Entry } from "../lib/activity";
import MediaNavigation from "./media-navigation";
import MediaThumbnail from "./media-thumbnail";
import { ConnectButton } from "./hub-context";
import Modal from "./modal";
import { HomePlaceholder } from "./placeholders";
import "./statistics.css";

type Props = {
  items: Media[];
  loading: boolean;
  error: string;
  demo: boolean;
  connected: boolean;
  onStart: () => void;
  onRetry: () => void;
  onNavigate: (s: string) => void;
  onEdit: (i: Media) => void;
};
type Selection = Group & { events?: Entry[] };
type Open = (group: Selection) => void;
const month = new Intl.DateTimeFormat("en-US", { month: "short" });
const fullDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});
const format = (day: string, monthOnly = false) =>
  (monthOnly ? month : fullDate).format(new Date(day + "T12:00:00"));
function Panel({
  title,
  help,
  children,
  wide = false,
}: {
  title: string;
  help: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <section className={"stat-panel" + (wide ? " stat-wide" : "")}>
      <h2>{title}</h2>
      <p>{help}</p>
      {children}
    </section>
  );
}
function Bars({
  groups,
  measure,
  open,
}: {
  groups: Group[];
  measure: "average" | "success" | "finished";
  open: Open;
}) {
  const [more, setMore] = useState(false);
  if (!groups.length) return <p className="stat-muted">No matching titles yet.</p>;
  return (
    <div className="stat-bars">
      {groups.slice(0, more ? undefined : 5).map((group) => {
        const n = group.items.length;
        const average = measure === "average";
        const count = group.items.filter((i) =>
          measure === "success" ? (i.score ?? 0) >= 80 : i.status === "finished",
        ).length;
        const value = average ? meanScore(group.items)! : (100 * count) / n;
        return (
          <button className="stat-bar" key={group.label} onClick={() => open(group)}>
            <span>
              {group.label}
              {average && (
                <small>
                  {" "}
                  · {n} {n === 1 ? "film" : "films"}
                </small>
              )}
            </span>
            <b>{average ? value + "/100" : count + " of " + n}</b>
            <i>
              <i style={{ width: value + "%" }} />
            </i>
          </button>
        );
      })}
      {groups.length > 5 && (
        <button className="home-link" aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? "Show fewer" : "Show all " + groups.length}
          <ChevronDown size={14} />
        </button>
      )}
    </div>
  );
}
function ActivityMap({
  events,
  years,
  open,
  today,
}: {
  events: Entry[];
  years: string[];
  open: Open;
  today: string;
}) {
  const [chosen, setChosen] = useState("");
  const choices = [...new Set([today.slice(0, 4), ...years])].sort().reverse();
  const year = choices.includes(chosen) ? chosen : years[0] || choices[0];
  const days = calendar(events, Number(year));
  const active = days.filter((d) => d.events.length);
  const weekStart = (new Date(year + "-01-01T00:00:00Z").getUTCDay() + 6) % 7;
  const columns = Math.ceil((days.length + weekStart) / 7);
  const scroll = useRef<HTMLDivElement>(null);
  const lastActive = active.at(-1)?.date;
  useEffect(() => {
    const container = scroll.current;
    if (!container) return;
    const last = container.querySelector<HTMLElement>("[data-latest]");
    container.scrollLeft = last ? last.offsetLeft - container.clientWidth * 0.74 : 0;
  }, [year, lastActive]);
  return (
    <section className="stat-panel stat-wide stat-calendar">
      <div className="stat-line">
        <h2>
          <CalendarDays size={20} /> Activity
        </h2>
        <select aria-label="Activity year" value={year} onChange={(e) => setChosen(e.target.value)}>
          {choices.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
      </div>
      <p>
        {active.length} active {active.length === 1 ? "day" : "days"} ·{" "}
        {active.reduce((n, d) => n + d.events.length, 0)} diary entries
      </p>
      <div className="heat-scroll" ref={scroll}>
        <div className="heat-chart" style={{ gridTemplateColumns: "repeat(" + columns + ", 1fr)" }}>
          {days.map(({ date, items, events }, i) => {
            const slot = i + weekStart,
              col = Math.floor(slot / 7) + 1;
            const count = events.length,
              label = format(date) + " · " + count + (count === 1 ? " entry" : " entries");
            return (
              <Fragment key={date}>
                {date.endsWith("-01") && (
                  <span
                    className="heat-month"
                    style={{ gridColumn: col + " / span 3", gridRow: 1 }}
                  >
                    {format(date, true)}
                  </span>
                )}
                <div
                  className="heat-slot"
                  data-latest={date === lastActive ? "" : undefined}
                  style={{ gridColumn: col, gridRow: (slot % 7) + 2 }}
                >
                  {count ? (
                    <button
                      className={"heat-cell level-" + Math.min(4, count)}
                      title={label}
                      aria-label={label}
                      onClick={() => open({ label: format(date), items, events })}
                    />
                  ) : (
                    <span
                      className={"heat-cell" + (date > today ? " future" : "")}
                      title={format(date)}
                    />
                  )}
                </div>
              </Fragment>
            );
          })}
        </div>
      </div>
      <div className="heat-legend">
        Fewer <i />
        <i className="level-1" />
        <i className="level-2" />
        <i className="level-3" />
        <i className="level-4" /> More
      </div>
    </section>
  );
}
export default function Statistics(props: Props) {
  const [kind, setKind] = useState("all");
  const [selection, open] = useState<Selection | null>(null);
  const today = localToday();
  const items = useMemo(
    () => props.items.filter((i) => kind === "all" || i.kind === kind),
    [props.items, kind],
  );
  const s = useMemo(() => statsFor(items, today), [items, today]);
  const peak = Math.max(1, ...s.distribution.map((b) => b.items.length));
  return (
    <div className="bookshelf-page home-page">
      <MediaNavigation current="stats" onNavigate={props.onNavigate} />
      <main className="home-main stats-main">
        <header className="home-heading">
          <div>
            <span className="collection-eyebrow">Your collection in numbers</span>
            <h1>
              Statistics<span className="home-dot">.</span>
            </h1>
            <p>
              {items.length} titles · {s.rated.length} rated{" "}
              {s.rated.length > 0 && "· " + meanScore(s.rated) + "/100 average"}
            </p>
          </div>
          <div className="stat-tabs" role="group" aria-label="Format">
            {Object.entries({ all: "All", book: "Books", movie: "Movies", tv: "TV" }).map(
              ([id, label]) => (
                <button key={id} aria-pressed={id === kind} onClick={() => setKind(id)}>
                  {label}
                </button>
              ),
            )}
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
          <div role="alert" className="bs-error">
            {props.error}
            <button onClick={props.onRetry}>Try again</button>
          </div>
        )}
        {props.loading ? (
          <HomePlaceholder />
        ) : (
          <>
            <div className="stat-grid">
              <ActivityMap years={s.years} events={s.events} today={today} open={open} />
              <Panel title="Your ratings" help="All-time scores. Select a bar to see the titles.">
                <div className="stat-hist">
                  {s.distribution.map((b, i) => (
                    <button
                      key={b.label}
                      disabled={!b.items.length}
                      aria-label={b.label + ", " + b.items.length + " titles"}
                      title={b.label}
                      onClick={() => open(b)}
                    >
                      <b>{b.items.length || ""}</b>
                      <i style={{ height: Math.max(2, (114 * b.items.length) / peak) + "px" }} />
                      <small>{i === 9 ? "90+" : 10 * i}</small>
                    </button>
                  ))}
                </div>
              </Panel>
              <Panel
                title="Taste over time"
                help="Most frequent genres by finish year. Each title counts once per genre."
              >
                {s.genresByYear.length ? (
                  <div className="genre-years">
                    {s.genresByYear.map(({ year, groups }) => (
                      <div key={year}>
                        <strong>{year}</strong>
                        {groups.slice(0, 3).map((g) => (
                          <button
                            key={g.label}
                            onClick={() => open({ ...g, label: year + " · " + g.label })}
                          >
                            {g.label} <b>{g.items.length}</b>
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="stat-muted">Add genres and finish dates to see your history.</p>
                )}
              </Panel>
              {(kind === "all" || kind === "movie") && (
                <>
                  <Panel
                    title="Favorite directors"
                    help="Average film rating. Directors with two or more scores come first."
                  >
                    <Bars groups={s.directors} measure="average" open={open} />
                  </Panel>
                  <Panel
                    title="Cinema by decade"
                    help="Average rating by release decade, across all years."
                  >
                    <Bars groups={s.decades} measure="average" open={open} />
                  </Panel>
                </>
              )}
              <Panel
                title="Who knows your taste?"
                help="Recommendations you scored 80 or higher out of all rated suggestions."
              >
                <Bars groups={s.sources} measure="success" open={open} />
              </Panel>
              {(kind === "all" || kind === "book") && (
                <>
                  <Panel
                    title="Series progress"
                    help="Books finished out of the volumes in your library."
                  >
                    <Bars groups={s.series} measure="finished" open={open} />
                  </Panel>
                  <Panel
                    wide
                    title="Reading pace"
                    help="Estimated from progress logged on different days, assuming you continue at the same pace."
                  >
                    {!s.reading.length && (
                      <p className="stat-muted">Start a book to track your pace.</p>
                    )}
                    {s.reading.map(({ item, pace }) => (
                      <button
                        key={item.id}
                        className="log-result"
                        onClick={() => open({ label: item.title, items: [item] })}
                      >
                        <span className="log-art">
                          <MediaThumbnail item={item} />
                        </span>
                        <span className="log-copy">
                          <strong>{item.title}</strong>
                          <small>
                            {pace
                              ? pace.rate.toLocaleString("en-US", { maximumFractionDigits: 1 }) +
                                " pages/day · " +
                                pace.remaining +
                                " pages left" +
                                (pace.estimate ? " · Finish around " + format(pace.estimate) : "")
                              : "Add a page count and log progress on two different days."}
                          </small>
                        </span>
                        <ArrowUpRight size={16} />
                      </button>
                    ))}
                  </Panel>
                </>
              )}
            </div>
            <button className="home-link" onClick={() => props.onNavigate("diary")}>
              Explore diary <ArrowUpRight size={16} />
            </button>
          </>
        )}
      </main>
      {selection && (
        <Modal title={selection.label} onClose={() => open(null)}>
          <div className="editor-body">
            <p className="form-hint">
              {selection.items.length} {selection.items.length === 1 ? "title" : "titles"}
            </p>
            {selection.items.map((item) => {
              const details = selection.events
                ?.filter((e) => e.item === item)
                .map(
                  (e) =>
                    (e.detail ||
                      {
                        rating: "Rated",
                        finish: "Finished",
                        repeat: item.kind === "book" ? "Reread" : "Rewatched",
                        progress: "Progress",
                        start: "Started",
                      }[e.action]) + (e.score != null ? " · " + e.score + "/100" : ""),
                );
              return (
                <button
                  key={item.id}
                  className="log-result"
                  onClick={() => {
                    open(null);
                    props.onEdit(item);
                  }}
                >
                  <span className="log-art">
                    <MediaThumbnail item={item} />
                  </span>
                  <span className="log-copy">
                    <strong>{item.title}</strong>
                    <small>
                      {details?.join(" / ") ||
                        [
                          typeNames[item.kind],
                          item.creator,
                          item.score != null ? item.score + "/100" : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                    </small>
                  </span>
                  <ArrowUpRight size={16} />
                </button>
              );
            })}
          </div>
        </Modal>
      )}
    </div>
  );
}
