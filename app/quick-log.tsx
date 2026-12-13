import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, Clapperboard, Minus, Plus } from "lucide-react";
import { blankMedia, statusNames, typeNames, type Media } from "../lib/media";
import { compareScore, progressDraft, type LogMode } from "../lib/activity";
import { getPageCount, readingFraction } from "../lib/bookshelf.mjs";
import { localToday } from "../lib/calendar-date.mjs";
import { searchLibrary, searchCatalog, existingHit, resolveHit, type Hit } from "../lib/catalog";
import { deviceStorage, readTmdbKey } from "../lib/storage";
import { bookIdentifiers, imdbId } from "../lib/service-exports";
import MediaThumbnail from "./media-thumbnail";
import Modal from "./modal";

type Props = {
  items: Media[];
  initial?: Media;
  mode?: LogMode;
  demo: boolean;
  onClose: () => void;
  onEdit: (item: Media) => void;
  onSave: (item: Media, repeatDate?: string) => Promise<void>;
};

function Title({ item, caption }: { item: Media; caption?: string }) {
  return (
    <>
      <span className="log-art">
        <MediaThumbnail item={item} />
      </span>
      <span className="log-copy">
        <strong>{item.title}</strong>
        <small>{[typeNames[item.kind], item.year, item.creator].filter(Boolean).join(" · ")}</small>
        {caption && <small>{caption}</small>}
      </span>
    </>
  );
}

function defaultMode(item: Media): LogMode {
  if (item.status === "finished") return "rate";
  return item.kind === "book" ? "progress" : "finish";
}

export default function QuickLog(props: Props) {
  const [choice, setChoice] = useState(props.initial);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [waiting, setWaiting] = useState("");
  const [message, setMessage] = useState("");
  const request = useRef<AbortController | null>(null);
  const key = readTmdbKey(deviceStorage());
  const local = searchLibrary(props.items, query);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!choice) input.current?.focus();
  }, [choice]);
  useEffect(() => cancel, []);
  function cancel() {
    request.current?.abort();
    request.current = null;
  }
  function select(item?: Media) {
    cancel();
    setWaiting("");
    setChoice(item);
  }

  function clear() {
    cancel();
    setHits([]);
    setWaiting("");
    setMessage("");
  }
  async function lookup(books: boolean, hit?: Hit) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const timer = setTimeout(() => controller.abort(), 8000);
    setMessage("");
    setWaiting(hit ? "Checking for an edition or IMDb ID…" : "Searching…");
    if (hit) setChoice(hit.item);
    else setHits([]);
    try {
      const options = { key, signal: controller.signal };
      if (hit) {
        const item = await resolveHit(hit, options);
        if (request.current === controller) setChoice(existingHit(props.items, item) || item);
      } else {
        const found = await searchCatalog(query, books, options);
        if (request.current !== controller) return;
        setHits(found);
        if (!found.length) setMessage("No matches. Try a shorter title or add it manually.");
      }
    } catch {
      if (request.current !== controller) return;
      if (hit) setChoice(hit.item);
      else setMessage("Couldn’t reach the catalog. Try again or add the title manually.");
    } finally {
      clearTimeout(timer);
      if (request.current === controller) setWaiting("");
    }
  }
  const existing = choice && props.items.find((i) => i.id === choice.id);
  const close = () => {
    if (!saving) props.onClose();
  };
  return (
    <Modal title={choice ? "Log activity" : "Find & log"} onClose={close}>
      <div className="editor-body log-body">
        {props.demo && <p className="form-hint">Sample library · Changes last until you reload.</p>}
        {choice ? (
          <LogForm
            key={choice.id}
            {...props}
            item={choice}
            existing={!!existing}
            saving={saving}
            setSaving={setSaving}
            back={props.initial ? undefined : () => select()}
            waiting={waiting}
          />
        ) : (
          <>
            <label className="log-query">
              <span className="sr-only">Search your library</span>
              <input
                type="search"
                data-log-focus
                ref={input}
                maxLength={500}
                placeholder="Title, author, year, ISBN or IMDb ID"
                value={query}
                onChange={(e) => {
                  clear();
                  setQuery(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && local.length && !e.nativeEvent.isComposing)
                    select(local[0]);
                }}
              />
            </label>
            {query.trim() && (
              <div>
                <p className="log-label">Search online</p>
                <div className="log-buttons">
                  <button className="secondary" disabled={!!waiting} onClick={() => lookup(true)}>
                    <BookOpen size={16} />
                    Books
                  </button>
                  <button className="secondary" disabled={!!waiting} onClick={() => lookup(false)}>
                    <Clapperboard size={16} />
                    Movies & TV
                  </button>
                </div>
                <p className="form-hint">
                  Online searches send your query and look up the selected title. Books use Open
                  Library. Movies and TV use {key ? "TMDB" : "Wikidata"}.
                </p>
                <p role="status" className="log-label">
                  {waiting || message}
                </p>
              </div>
            )}
            <div>
              <p className="log-label">
                Your library · {local.length} {local.length === 1 ? "match" : "matches"}
              </p>
              <div className="log-results">
                {local.slice(0, query.trim() ? local.length : 6).map((item) => (
                  <button className="log-result" key={item.id} onClick={() => select(item)}>
                    <Title item={item} />
                    <span>{item.score ?? statusNames[item.status]}</span>
                    <ArrowRight size={15} />
                  </button>
                ))}
              </div>
            </div>
            {hits.length > 0 && (
              <div>
                <p className="log-label">From {hits[0].item.source}</p>
                {hits.map((hit) => {
                  const found = existingHit(props.items, hit.item);
                  return (
                    <button
                      className="log-result"
                      key={hit.item.id}
                      disabled={!!waiting}
                      onClick={() =>
                        found ? select(found) : lookup(hit.item.kind === "book", hit)
                      }
                    >
                      <Title item={hit.item} caption={hit.description} />
                      <span>{found ? "In library" : "Log"}</span>
                      <ArrowRight size={15} />
                    </button>
                  );
                })}
              </div>
            )}
            <button
              className="secondary"
              onClick={() => props.onEdit({ ...blankMedia(), title: query.trim() })}
            >
              <Plus size={16} />
              Add manually
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}

type FormProps = Props & {
  item: Media;
  existing: boolean;
  back?: () => void;
  waiting: string;
  saving: boolean;
  setSaving: (busy: boolean) => void;
};
function LogForm({
  item,
  items,
  existing,
  mode: initialMode,
  back,
  waiting,
  saving,
  setSaving,
  onEdit,
  onSave,
}: FormProps) {
  const [mode, setMode] = useState<LogMode>(initialMode || defaultMode(item));
  const [error, setError] = useState("");
  const [score, setScore] = useState(item.score?.toString() ?? "");
  const [note, setNote] = useState(item.notes);
  const [date, setDate] = useState(localToday());
  const total = getPageCount(item);
  const fraction = readingFraction(item);
  const [percent, setPercent] = useState(item.progress.includes("%") || (!total && !item.progress));
  const [position, setPosition] = useState(
    item.progress.match(/[\d,]+/)?.[0]?.replaceAll(",", "") ?? "",
  );
  const book = item.kind === "book",
    progress = mode === "progress",
    repeat = mode === "repeat";
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    first.current?.focus({ preventScroll: true });
    first.current?.select();
    first.current?.closest("dialog")?.scrollTo(0, 0);
  }, [mode]);
  const value = Number(score);
  const valid = score !== "" && Number.isInteger(value) && value >= 0 && value <= 100;
  const comparison = valid ? compareScore(items, item, value) : "";
  const label = progress
    ? "Save progress"
    : mode === "rate"
      ? "Save rating"
      : repeat
        ? book
          ? "Save reread"
          : "Save rewatch"
        : book
          ? "Finish book"
          : "Save watch";
  const ids = bookIdentifiers(item);
  const missing = book ? !ids.isbn10 && !ids.isbn13 : !imdbId(item);
  const max = percent ? 100 : (total ?? 30000);
  function changeMode(next: LogMode) {
    setMode(next);
    setError("");
  }
  async function commit(draft: Media, again?: string) {
    if (saving || waiting) return;
    setSaving(true);
    setError("");
    try {
      await onSave(draft, again);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }
  function submit() {
    if (progress) {
      if (
        !position ||
        !Number.isInteger(Number(position)) ||
        Number(position) < 0 ||
        Number(position) > max
      ) {
        setError("Enter a whole number between 0 and " + max + ".");
        return;
      }
      if (Number(position) === (percent ? 100 : total)) {
        changeMode("finish");
        return;
      }
      void commit(progressDraft(item, Number(position), percent));
      return;
    }
    if (score !== "" && !valid) {
      setError("Choose a whole number from 0 to 100.");
      return;
    }
    if (mode !== "rate" && (!date || date > localToday())) {
      setError("Choose today or an earlier date.");
      return;
    }
    const draft = makeDraft();
    void commit(draft, repeat ? date : undefined);
  }
  function makeDraft() {
    const draft = { ...item, notes: note, score: valid ? value : score === "" ? null : item.score };
    if (mode === "finish") {
      draft.status = "finished";
      draft.completedAt = date;
      if (book) draft.progress = total ? "Page " + total + " of " + total : "100%";
    }
    return draft;
  }
  function editDetails() {
    const draft = makeDraft();
    if (
      progress &&
      position &&
      Number.isInteger(Number(position)) &&
      Number(position) >= 0 &&
      Number(position) <= max
    ) {
      onEdit(progressDraft(draft, Number(position), percent));
    } else onEdit(draft);
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <fieldset className="log-fields" disabled={saving}>
        {back && (
          <button type="button" className="home-link" onClick={back}>
            <ArrowLeft size={14} />
            Search results
          </button>
        )}
        <div className="log-selected">
          <Title
            item={item}
            caption={[
              existing ? statusNames[item.status] : item.source,
              book && total ? total + " pages" : "",
              item.isbn && "ISBN " + item.isbn,
            ]
              .filter(Boolean)
              .join(" · ")}
          />
        </div>
        {progress ? (
          <div>
            <label htmlFor="log-position">Where did you stop?</label>
            <div className="log-row">
              <input
                data-log-focus
                ref={first}
                id="log-position"
                type="number"
                inputMode="numeric"
                step={1}
                min={0}
                max={max}
                required
                value={position}
                onChange={(e) => setPosition(e.target.value)}
              />
              <select
                value={percent ? "percent" : "page"}
                aria-label="Progress unit"
                onChange={(e) => {
                  const pct = e.target.value === "percent";
                  setPosition(
                    total && position
                      ? String(
                          Math.round(
                            pct
                              ? (Number(position) * 100) / total
                              : (Number(position) * total) / 100,
                          ),
                        )
                      : "",
                  );
                  setPercent(pct);
                  first.current?.focus();
                }}
              >
                <option value="page">Page</option>
                <option value="percent">Percent</option>
              </select>
            </div>
            {(percent || total) && (
              <div className="home-progress">
                <span
                  style={{
                    width: Math.min(100, Math.max(0, (100 * Number(position)) / max)) + "%",
                  }}
                />
              </div>
            )}
            <p className="form-hint" aria-live="polite">
              {position && total && Number(position) <= max
                ? total - Math.round(Number(position) * (percent ? total / 100 : 1)) + " pages left"
                : item.progress
                  ? "Last saved · " + item.progress
                  : fraction === null
                    ? "Enter a page or percentage."
                    : ""}
            </p>
          </div>
        ) : (
          <>
            <label htmlFor="quick-score">Your rating · 0–100</label>
            <div className="log-row score-row">
              <button
                type="button"
                className="secondary"
                aria-label="Lower rating"
                onClick={() => setScore(String(Math.max(0, (valid ? value : 75) - 1)))}
              >
                <Minus size={17} />
              </button>
              <input
                id="quick-score"
                type="number"
                inputMode="numeric"
                data-log-focus
                ref={first}
                min={0}
                max={100}
                step={1}
                placeholder="Unrated"
                value={score}
                onChange={(e) => setScore(e.target.value)}
              />
              <button
                type="button"
                className="secondary"
                aria-label="Raise rating"
                onClick={() => setScore(String(Math.min(100, (valid ? value : 75) + 1)))}
              >
                <Plus size={17} />
              </button>
            </div>
            <input
              type="range"
              aria-label="Adjust rating"
              min={0}
              max={100}
              value={valid ? value : 75}
              onChange={(e) => setScore(e.target.value)}
            />
            <div className="log-compare" aria-live="polite">
              {comparison ||
                (valid
                  ? "Your score · " + value + "/100"
                  : "Leave blank to save without a rating.")}
            </div>
            {mode !== "rate" && (
              <label>
                {book ? "Date finished" : "Date watched"}
                <input
                  required
                  type="date"
                  max={localToday()}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
            )}
            <details>
              <summary>Private notes{note ? " · " + note.length + " characters" : ""}</summary>
              <textarea
                rows={3}
                aria-label="Your notes"
                maxLength={20000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </details>
            {repeat && (
              <p className="form-hint">
                Adds a diary entry. Your original finish date stays the same.
              </p>
            )}
          </>
        )}
        {error && (
          <p className="error-box" role="alert">
            {error}
          </p>
        )}
        <div className="log-buttons">
          <button type="submit" disabled={!!waiting} className="primary">
            {saving ? "Saving…" : label}
          </button>
          {book && item.status !== "finished" && (
            <button
              type="button"
              className="secondary"
              onClick={() => changeMode(progress ? "finish" : "progress")}
            >
              {progress ? "Finish & rate" : "Update page"}
            </button>
          )}
          {item.status === "finished" && (
            <button
              className="secondary"
              type="button"
              onClick={() => changeMode(repeat ? "rate" : "repeat")}
            >
              {repeat ? "Edit rating" : book ? "Log reread" : "Log rewatch"}
            </button>
          )}
          {item.status === "planned" && (
            <button
              type="button"
              disabled={!!waiting}
              className="secondary"
              onClick={() => commit({ ...item, status: "progress" })}
            >
              {book ? "Start reading" : "Start watching"}
            </button>
          )}
          {!existing && (
            <button
              type="button"
              className="secondary"
              disabled={!!waiting}
              onClick={() => commit(item)}
            >
              Save for later
            </button>
          )}
        </div>
        <button className="home-link" type="button" disabled={!!waiting} onClick={editDetails}>
          Edit all details <ArrowRight size={14} />
        </button>
        {waiting && (
          <p className="form-hint" role="status">
            {waiting}
          </p>
        )}
        {!waiting && missing && (
          <p className="form-hint">
            You can log this now. Add{" "}
            {book ? "an edition ISBN for Goodreads" : "an IMDb ID for Criticker"} later to include
            it in the export.
          </p>
        )}
      </fieldset>
    </form>
  );
}
