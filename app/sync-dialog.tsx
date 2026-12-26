import { useMemo, useState } from "react";
import { ArrowUpRight, Check, Download, RefreshCw, Upload } from "lucide-react";
import type { Media } from "../lib/media";
import { statusNames } from "../lib/media";
import { localToday } from "../lib/calendar-date.mjs";
import { critickerExport, goodreadsExport } from "../lib/service-exports";
import {
  applyImport,
  markSent,
  outgoing,
  planImport,
  readServiceExport,
  scoreFrom,
  shelfKey,
  type Shelf,
  serviceNames,
  serviceValue,
  type Choice,
  type ImportPlan,
  type Service,
} from "../lib/sync";
import { importItems } from "../lib/library";
import Modal from "./modal";
import "./sync-dialog.css";

type Props = {
  items: Media[];
  demo: boolean;
  onClose: () => void;
  /** Save a change to the whole library in one step. */
  onUpdate: (change: (items: Media[]) => Media[], summary: string) => Promise<void>;
  onNotice: (message: string) => void;
};

const help: Record<Service, { export: string; exportLink: string; importLink: string }> = {
  goodreads: {
    export:
      "In Goodreads, open My Books → Import and export → Export Library, then download the file.",
    exportLink: "https://www.goodreads.com/review/import",
    importLink: "https://www.goodreads.com/review/import",
  },
  criticker: {
    export: "On Criticker, export your ratings as a CSV file from your profile.",
    exportLink: "https://www.criticker.com/",
    importLink: "https://www.criticker.com/import/",
  },
};

/** Where to update a title on the service: its own page when known, else a Goodreads search. */
function pageFor(item: Media, service: Service): string {
  if (service === "criticker")
    return /^https:\/\/www\.criticker\.com\//.test(item.sourceUrl || "") ? item.sourceUrl! : "";
  const bookId = item.metadata?.["Book Id"];
  if (bookId && /^\d+$/.test(bookId)) return `https://www.goodreads.com/book/show/${bookId}`;
  return `https://www.goodreads.com/search?q=${encodeURIComponent([item.title, item.creator].filter(Boolean).join(" "))}`;
}

function shownShelf({ status, completedAt }: Shelf) {
  return [statusNames[status], completedAt].filter(Boolean).join(" · ");
}

/** How a value reads in the service's own terms. */
function shown(value: number | null | undefined, service: Service) {
  if (value === null || value === undefined) return "Unrated";
  return service === "goodreads" ? `${value}★` : `${value}`;
}

export default function SyncDialog({ items, demo, onClose, onUpdate, onNotice }: Props) {
  const [service, setService] = useState<Service>("goodreads");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [addNew, setAddNew] = useState(true);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [downloaded, setDownloaded] = useState(false);
  const name = serviceNames[service];
  const out = useMemo(() => outgoing(items, service), [items, service]);
  const files = useMemo(() => {
    const result = service === "goodreads" ? goodreadsExport(out.send) : critickerExport(out.send);
    const left = new Set(result.issues.map((issue) => issue.item.id));
    return { ...result, included: out.send.filter((item) => !left.has(item.id)) };
  }, [out, service]);
  // Titles that can't go in a file: Criticker skips ones it has, Goodreads needs an ISBN.
  const byHand = useMemo(
    () => [...out.byHand, ...files.issues.map((issue) => issue.item)],
    [out, files],
  );
  const [showAll, setShowAll] = useState(false);

  function displayChange(item: Media) {
    const rating = shown(serviceValue(item, service), service);
    return service === "goodreads"
      ? [statusNames[item.status], item.status === "finished" && item.completedAt, rating]
          .filter(Boolean)
          .join(" · ")
      : rating;
  }

  function switchTo(next: Service) {
    setService(next);
    setPlan(null);
    setChoices({});
    setError("");
    setDownloaded(false);
    setShowAll(false);
  }

  async function readFile(file: File) {
    setError("");
    setPlan(null);
    setChoices({});
    try {
      const { incoming, errors } = readServiceExport(await file.text(), service);
      if (!incoming.length)
        throw new Error(
          errors.slice(0, 3).join(" · ") ||
            `No ${name} titles were found in that file. Check it is the ${name} export.`,
        );
      setSkipped(errors);
      setPlan(planImport(items, incoming, service));
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (cause) {
      setError((cause as Error).message || "That didn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const applyChanges = () =>
    run(async () => {
      if (!plan) return;
      const today = localToday();
      let updated = 0;
      let added = 0;
      await onUpdate((current) => {
        const result = applyImport(current, plan, choices, service, today);
        updated = result.updated;
        if (!addNew || !plan.additions.length) return result.items;
        // New titles carry the service's rating as imported, which also tells the
        // next sync what the service holds.
        const imported = importItems(result.items, plan.additions);
        added = imported.added;
        return imported.items;
      }, `Sync from ${name}`);
      onNotice(
        [
          updated && `${updated} ${updated === 1 ? "title" : "titles"} updated`,
          added && `${added} new ${added === 1 ? "title" : "titles"} added`,
        ]
          .filter(Boolean)
          .join(" · ") || `In step with ${name}`,
      );
      setPlan(null);
      setDownloaded(false);
      setChoices({});
    });

  function download() {
    files.files.forEach((file, index) => {
      const url = URL.createObjectURL(new Blob([file.csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      const part = files.files.length > 1 ? `-part-${index + 1}` : "";
      link.download = `shelf-and-screen-${service}-changes${part}${demo ? "-sample" : ""}-${localToday()}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    setDownloaded(true);
    onNotice("File downloaded");
  }

  const markDone = (list: Media[], what: string) =>
    run(async () => {
      const ids = new Set(list.map((item) => item.id));
      await onUpdate(
        (current) => markSent(current, ids, service, localToday(), list),
        `Sync to ${name}`,
      );
      onNotice(what);
      setDownloaded(false);
    });

  // Ratings and shelves are decided separately, even for the same title.
  const rows = plan
    ? [
        ...plan.differences.map((difference) => ({
          key: difference.item.id,
          label: "Rating",
          item: difference.item,
          reason: difference.reason,
          conflict: difference.conflict,
          suggested: difference.suggested,
          mine: String(difference.item.score ?? "Unrated"),
          theirs: shown(difference.there, service),
          note:
            service === "goodreads" && difference.there !== null
              ? ` = ${scoreFrom(difference.there, service)}`
              : "",
        })),
        ...plan.shelves.map((difference) => ({
          key: shelfKey(difference.item.id),
          label: "Shelf",
          item: difference.item,
          reason: difference.reason,
          conflict: difference.conflict,
          suggested: difference.suggested,
          mine: shownShelf(difference.here),
          theirs: shownShelf(difference.there),
          note: "",
        })),
      ]
    : [];
  const conflicts = rows.filter((row) => row.conflict).length;
  const takeTheirs = rows.filter((row) => (choices[row.key] ?? row.suggested) === "theirs").length;
  const matching = plan ? plan.snapshots.size - new Set(rows.map((row) => row.item.id)).size : 0;

  return (
    <Modal title="Sync your library" wide onClose={() => !busy && onClose()}>
      <div className="editor-body sync-body">
        <p className="body-copy">
          Goodreads and Criticker don't let other apps change your library there, so syncing works
          with their files: bring in their export, choose what to keep, then send back a file of
          your changes. Each title remembers what the service had last time, so only real changes
          come up.
        </p>
        {demo && <p className="import-warning">You're syncing the sample library.</p>}
        <div className="source-tabs" aria-label="Service">
          {(["goodreads", "criticker"] as Service[]).map((id) => (
            <button
              key={id}
              aria-pressed={service === id}
              className={service === id ? "selected" : ""}
              onClick={() => switchTo(id)}
            >
              {serviceNames[id]}
            </button>
          ))}
        </div>

        <section className="sync-step" aria-labelledby="sync-in">
          <h3 id="sync-in">
            <span className="sync-number">1</span>Bring in changes from {name}
          </h3>
          <p className="form-hint">
            {help[service].export}{" "}
            <a href={help[service].exportLink} target="_blank" rel="noreferrer">
              Open {name} <ArrowUpRight size={12} />
            </a>
          </p>
          <label className="upload-area sync-upload">
            <Upload size={20} />
            <strong>Choose the {name} export</strong>
            <span>CSV file</span>
            <input
              type="file"
              accept=".csv,text/csv"
              disabled={busy}
              onChange={(event) => event.target.files?.[0] && readFile(event.target.files[0])}
            />
          </label>
          {plan && (
            <div className="sync-plan">
              <p className="sync-summary">
                {rows.length} {rows.length === 1 ? "difference" : "differences"}
                {conflicts > 0 && ` (${conflicts} need your choice)`} · {matching} already match ·{" "}
                {plan.additions.length} new on {name}
              </p>
              {skipped.length > 0 && (
                <details className="sync-skipped">
                  <summary>
                    {skipped.length} {skipped.length === 1 ? "row was" : "rows were"} skipped
                  </summary>
                  {skipped.slice(0, 20).map((message) => (
                    <p key={message}>{message}</p>
                  ))}
                </details>
              )}
              {rows.length > 0 && (
                <ul className="sync-list">
                  {rows.map((row) => {
                    const choice = choices[row.key] ?? row.suggested;
                    const set = (next: Choice) => setChoices({ ...choices, [row.key]: next });
                    return (
                      <li key={row.key} className={row.conflict ? "is-conflict" : ""}>
                        <div className="sync-title">
                          <strong>{row.item.title}</strong>
                          <span>
                            {row.label} · {row.reason}
                          </span>
                        </div>
                        <div
                          className="sync-choice"
                          role="radiogroup"
                          aria-label={`${row.label} for ${row.item.title}`}
                        >
                          <button
                            type="button"
                            role="radio"
                            aria-checked={choice === "mine"}
                            onClick={() => set("mine")}
                          >
                            <small>Here</small>
                            {row.mine}
                          </button>
                          <button
                            type="button"
                            role="radio"
                            aria-checked={choice === "theirs"}
                            onClick={() => set("theirs")}
                          >
                            <small>{name}</small>
                            {row.theirs}
                            {row.note && <em>{row.note}</em>}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              {plan.additions.length > 0 && (
                <label className="sync-check">
                  <input
                    type="checkbox"
                    checked={addNew}
                    onChange={(event) => setAddNew(event.target.checked)}
                  />
                  Also add the {plan.additions.length}{" "}
                  {plan.additions.length === 1 ? "title" : "titles"} that are only on {name}
                </label>
              )}
              <div className="sync-actions">
                <button className="primary" disabled={busy} onClick={applyChanges}>
                  <Check size={15} />
                  {takeTheirs || (addNew && plan.additions.length)
                    ? `Apply: ${takeTheirs} from ${name}${addNew && plan.additions.length ? `, ${plan.additions.length} new` : ""}`
                    : "Record as in step"}
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="sync-step" aria-labelledby="sync-out">
          <h3 id="sync-out">
            <span className="sync-number">2</span>Send your changes to {name}
          </h3>
          {files.included.length + byHand.length === 0 ? (
            <p className="form-hint sync-done">
              <RefreshCw size={13} /> No tracked changes to send to {name}.
            </p>
          ) : (
            <>
              {files.included.length > 0 && (
                <>
                  <p className="form-hint">
                    {files.included.length}{" "}
                    {files.included.length === 1 ? "title has" : "titles have"} changed since your
                    last sync. Download the file, import it on {name}, then mark it as sent.
                  </p>
                  <ul className="sync-preview">
                    {files.included.slice(0, 6).map((item) => (
                      <li key={item.id}>
                        {item.title} <span>{displayChange(item)}</span>
                      </li>
                    ))}
                    {files.included.length > 6 && (
                      <li className="sync-more">and {files.included.length - 6} more</li>
                    )}
                  </ul>
                  <div className="sync-actions">
                    <button className="primary" disabled={busy} onClick={download}>
                      <Download size={15} /> Download file for {name}
                    </button>
                    <a
                      className="secondary"
                      href={help[service].importLink}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open {name} import <ArrowUpRight size={13} />
                    </a>
                    <button
                      className="secondary"
                      disabled={busy || !downloaded}
                      onClick={() => markDone(files.included, `Marked as sent to ${name}`)}
                    >
                      <Check size={15} /> I've imported it
                    </button>
                  </div>
                </>
              )}
              {byHand.length > 0 && (
                <div className="sync-by-hand">
                  <strong>{byHand.length} to update manually</strong>
                  <p className="form-hint">
                    {service === "criticker"
                      ? "Criticker's importer skips titles it already has, so update these there by hand:"
                      : "Goodreads can only import books with an ISBN, so update these there by hand:"}
                  </p>
                  <ul className="sync-preview">
                    {byHand.slice(0, showAll ? undefined : 8).map((item) => (
                      <li key={item.id}>
                        {pageFor(item, service) ? (
                          <a href={pageFor(item, service)} target="_blank" rel="noreferrer">
                            {item.title} <ArrowUpRight size={11} />
                          </a>
                        ) : (
                          item.title
                        )}{" "}
                        <span>→ {displayChange(item)}</span>
                      </li>
                    ))}
                    {byHand.length > 8 && !showAll && (
                      <li className="sync-more">
                        <button type="button" onClick={() => setShowAll(true)}>
                          Show all {byHand.length}
                        </button>
                      </li>
                    )}
                  </ul>
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => markDone(byHand, `Marked as updated on ${name}`)}
                  >
                    <Check size={15} /> I've updated these on {name}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
        {error && (
          <div className="error-box" role="alert">
            {error}
          </div>
        )}
      </div>
    </Modal>
  );
}
