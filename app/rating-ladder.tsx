import { useMemo, useState } from "react";
import { Scale, Trophy, X } from "lucide-react";
import { compareScore, ratingPeers, scorePosition } from "../lib/activity";
import { comparisonStep, scoreBins, type Bounds } from "../lib/statistics";
import { type Media } from "../lib/media";
import MediaThumbnail from "./media-thumbnail";
import "./ranking.css";

const start = { low: -1, high: 101 };
export default function RatingLadder({
  item,
  items,
  value,
  onScore,
}: {
  item: Media;
  items: Media[];
  value: number | null;
  onScore: (n: string) => void;
}) {
  const peers = useMemo(() => ratingPeers(items, item), [items, item]);
  const bins = useMemo(() => scoreBins(peers), [peers]);
  const [bounds, setBounds] = useState<Bounds | null>(null);
  if (!peers.length)
    return (
      <p className="form-hint">
        {value === null
          ? "Leave blank to save without a rating."
          : "Your score · " + value + "/100"}
      </p>
    );
  const { rank, percentile, ties } = scorePosition(peers, value ?? 0);
  const peak = Math.max(...bins.map((b) => b.items.length));
  const position = rank - 1;
  const stack = peers.slice().reverse();
  stack.splice(position, 0, { ...item, score: value });
  const offset = Math.max(0, Math.min(position - 2, stack.length - 5));
  const celebrate =
    value !== null &&
    rank <= 10 &&
    stack.length > 10 &&
    (item.score === null || scorePosition(peers, item.score).rank > 10);
  const { opponent } = comparisonStep(peers, bounds || start);
  function choose(choice: "above" | "tie" | "below") {
    if (!opponent || !bounds) return;
    const s = opponent.score!;
    if (choice === "tie") {
      onScore(String(s));
      setBounds(null);
      return;
    }
    const next = choice === "above" ? { ...bounds, low: s } : { ...bounds, high: s };
    const step = comparisonStep(peers, next);
    if (step.opponent) setBounds(next);
    else {
      onScore(String(step.suggested));
      setBounds(null);
    }
  }
  return (
    <div className="ranking">
      <div className="ranking-head">
        <span
          className="rank-mini"
          role="img"
          aria-label={
            "Your previous scores. " + bins.map((b) => b.label + " · " + b.items.length).join(", ")
          }
        >
          {bins.map((b) => (
            <i
              key={b.label}
              style={{ height: Math.max(2, (22 * b.items.length) / peak) }}
              title={b.label + " · " + b.items.length}
            />
          ))}
        </span>
        <button
          type="button"
          className="home-link"
          aria-expanded={!!bounds}
          onClick={() => setBounds(bounds ? null : start)}
        >
          {bounds ? (
            <>
              <X size={14} />
              Close comparison
            </>
          ) : (
            <>
              <Scale size={15} />
              Help me decide
            </>
          )}
        </button>
      </div>
      {bounds && opponent ? (
        <div className="duel">
          <p>Which did you prefer?</p>
          <div>
            <button
              type="button"
              onClick={() => choose("above")}
              disabled={opponent.score! + 1 >= bounds.high}
            >
              <span className="log-art">
                <MediaThumbnail item={item} />
              </span>
              {item.title}
            </button>
            <button type="button" onClick={() => choose("tie")}>
              Tie at {opponent.score}
            </button>
            <button
              type="button"
              onClick={() => choose("below")}
              disabled={opponent.score! - 1 <= bounds.low}
            >
              <span className="log-art">
                <MediaThumbnail item={opponent} />
              </span>
              {opponent.title}
            </button>
          </div>
          <small>Compare to narrow down a score. You can adjust it before saving.</small>
        </div>
      ) : value === null ? (
        <p className="form-hint">Leave blank to save without a rating.</p>
      ) : (
        <>
          <div className="ranking-summary" aria-live="polite">
            <b>
              {ties > 0 ? "Tied at " : ""}#{rank} of {stack.length}
            </b>
            {celebrate && (
              <span className="top-ten">
                <Trophy size={14} /> Top 10
              </span>
            )}
            <span>Higher than {percentile}%</span>
            <span className="sr-only">{compareScore(items, item, value)}</span>
          </div>
          <div className="ranking-window" style={{ height: Math.min(5, stack.length) * 32 }}>
            {stack.slice(Math.max(0, offset - 3), offset + 8).map((i, n) => {
              const index = Math.max(0, offset - 3) + n;
              return (
                <div
                  key={i.id}
                  className={"ranking-row" + (i.id === item.id ? " rating-current" : "")}
                  style={{ transform: "translateY(" + 32 * (index - offset) + "px)" }}
                >
                  <span>#{stack.findIndex((j) => j.score === i.score) + 1}</span>
                  <span title={i.title}>{i.title}</span>
                  <strong>{i.score}</strong>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
