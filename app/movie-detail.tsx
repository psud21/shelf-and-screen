import { useState, useEffect, useRef, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Star } from "lucide-react";
import { runtimeLabel, statusNames, type Media } from "../lib/media";
import { useHub } from "./hub-context";
import StoryDialog from "./story-dialog";
import StoryText from "./story-text";
import "./movie-detail.css";

type Props = {
  externalBusy?: boolean;
  extras?: ReactNode | ((busy: boolean) => ReactNode);
  item: Media;
  poster: ReactNode;
  artwork: string;
  onClose: () => void;
  onEdit: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
};

export default function MovieDetail(props: Props) {
  const { item } = props;
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const poster = panel.current;
    const origin = document.querySelector<HTMLElement>(
      '[data-media-id="' + CSS.escape(item.id) + '"]',
    );
    if (!poster || !origin || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rect = origin.getBoundingClientRect(),
      dest = poster.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > innerHeight || !dest.width) return;
    const dx = rect.left + rect.width / 2 - dest.left - dest.width / 2,
      dy = rect.top + rect.height / 2 - dest.top - dest.height / 2;
    const animation = poster.animate(
      [
        {
          transform:
            "translate(" +
            dx +
            "px," +
            dy +
            "px) scale(" +
            Math.min(1, rect.width / dest.width) +
            ")",
          opacity: 0.25,
        },
        { transform: "none", opacity: 1 },
      ],
      { duration: 380, easing: "cubic-bezier(.2,.7,.2,1)" },
    );
    return () => animation.cancel();
  }, [item.id]);
  // A real wide still when one is saved; otherwise the poster, blurred.
  const [failedBackdrop, setFailedBackdrop] = useState("");
  const saved = /^https:\/\//i.test(item.backdropUrl || "") ? item.backdropUrl! : "";
  // If the backdrop cannot load, fall back to the blurred poster.
  const backdrop = saved && saved !== failedBackdrop ? saved : "";
  const { log, locked: blocked } = useHub();
  const isTV = item.kind === "tv",
    locked = !!props.externalBusy;
  const finished = item.status === "finished";
  return (
    <StoryDialog
      label={`${item.title} · ${isTV ? "TV show" : "movie"} details`}
      className="movie-detail-dialog"
      busy={locked}
      onClose={props.onClose}
    >
      <div className={`film-hero ${backdrop ? "has-backdrop" : ""}`}>
        {(backdrop || props.artwork) && (
          <img
            key={backdrop || props.artwork}
            className={`film-backdrop ${backdrop ? "is-wide" : ""}`}
            src={backdrop || props.artwork}
            alt=""
            aria-hidden="true"
            onError={(event) => {
              if (backdrop) setFailedBackdrop(backdrop);
              else event.currentTarget.style.visibility = "hidden";
            }}
          />
        )}
        <div className="film-hero-content">
          <div ref={panel} className="film-poster" aria-hidden="true">
            {props.poster}
          </div>
          <div className="film-title">
            <span className="story-kicker">
              {isTV ? "FROM YOUR TV COLLECTION" : "FROM YOUR SCREEN COLLECTION"}
            </span>
            <h2>{item.title}</h2>
            <p className="story-meta">
              {[item.year, item.creator, runtimeLabel(item.runtime), item.genre]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <div className="film-rating-row">
              <span className={`story-score ${item.score === null ? "is-unrated" : ""}`}>
                {item.score === null ? (
                  "Not rated yet"
                ) : (
                  <>
                    {item.score}
                    <small>/100</small>
                  </>
                )}
              </span>
              <span className="story-status">
                {item.status === "finished" ? "Watched" : statusNames[item.status]}
              </span>
            </div>
            {item.platform && <p className="story-meta film-platform">{item.platform}</p>}
            <div className="film-actions">
              <button
                className="story-action is-primary"
                disabled={locked || blocked}
                onClick={() => {
                  props.onClose();
                  log(item, finished ? "rate" : "finish");
                }}
              >
                <Star size={14} />
                {finished ? "Rate & review" : "Watched & rate"}
              </button>
              {finished && (
                <button
                  className="story-action"
                  disabled={locked || blocked}
                  onClick={() => {
                    props.onClose();
                    log(item, "repeat");
                  }}
                >
                  Log rewatch
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
      <div className="film-body">
        <StoryText item={item} disabled={locked} onAddNote={props.onEdit} />
        {item.progress && <p className="film-progress">Last watched · {item.progress}</p>}
        {typeof props.extras === "function" ? props.extras(locked) : props.extras}
        <footer className="film-footer">
          <button className="film-all-details" disabled={locked} onClick={props.onEdit}>
            Edit all details
          </button>
          {(props.onPrevious || props.onNext) && (
            <div>
              <button
                className="film-step"
                aria-label={isTV ? "Previous show" : "Previous movie"}
                disabled={!props.onPrevious || locked}
                onClick={props.onPrevious}
              >
                <ChevronLeft size={17} />
              </button>
              <span>{isTV ? "Show" : "Film"}</span>
              <button
                className="film-step"
                aria-label={isTV ? "Next show" : "Next movie"}
                disabled={!props.onNext || locked}
                onClick={props.onNext}
              >
                <ChevronRight size={17} />
              </button>
            </div>
          )}
        </footer>
      </div>
    </StoryDialog>
  );
}
