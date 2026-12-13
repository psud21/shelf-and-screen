import { useEffect, useMemo, useRef, useState } from "react";
import ReleaseNotice from "./release-notice";
import { CheckCircle2, Sparkles } from "lucide-react";
import { blankMedia, type Media } from "../lib/media";
import { importItems } from "../lib/library";
import { saveEdit, undoEdit, checkedRemove, EditConflict, type LogMode } from "../lib/activity";
import QuickLog from "./quick-log";
import Diary from "./diary";
import Statistics from "./statistics";
import { sections } from "./media-navigation";
import {
  createStore,
  deviceStorage,
  readCache,
  readConnection,
  writeConnection,
  type Connection,
  type LibraryStore,
} from "../lib/storage";
import { demoItems } from "../lib/demo";

import Bookshelf from "./bookshelf";
import ConnectionDialog from "./connection-dialog";
import ExportPanel from "./export-panel";
import { HubContext, type SaveState } from "./hub-context";
import ImportDialog from "./import-dialog";
import MediaEditor from "./media-editor";
import Modal from "./modal";
import MovieGallery from "./movie-gallery";
import Overview from "./overview";
import Queue from "./queue";
import Home from "./home";
import SyncDialog from "./sync-dialog";
import TVGallery from "./tv-gallery";
import "./collection.css";
import "./logging.css";

type View = "all" | "planned" | "progress" | "finished" | "paused" | "kindle";
type Editing = { item: Media; session: number; identifier: boolean; recommendation: boolean };

const STARTED_KEY = "shelf-screen-started";
const sectionForHash = new Map(sections.map((s) => ["#" + s.hash, s.id]));
const hashForSection = new Map(sections.map((s) => [s.id, s.hash]));
type Collision = { conflict: EditConflict; draft: Media; resolve: (ok: boolean) => void };
export default function Hub() {
  const storage = useMemo(deviceStorage, []);
  const [connection, setConnection] = useState<Connection | null>(() => readConnection(storage));
  const [store, setStore] = useState(() => (connection ? createStore(connection, storage) : null));
  const alreadyLoaded = useRef<LibraryStore | null>(null);
  const [quick, setQuick] = useState<{ item?: Media; mode?: LogMode } | null>(null);
  const [collision, setCollision] = useState<Collision | null>(null);
  const [undo, setUndo] = useState<{ saved: Media; prior?: Media } | null>(null);
  const [real, setReal] = useState<Media[]>([]),
    [samples, setSamples] = useState(demoItems),
    [demo, setDemo] = useState(true),
    [loading, setLoading] = useState(!!connection),
    [loadError, setLoadError] = useState("");
  const [view, setView] = useState<View>("all"),
    [kind, setKind] = useState("home"),
    [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Editing | null>(null),
    [busy, setBusy] = useState(false),
    [formError, setFormError] = useState("");
  const [importOpen, setImportOpen] = useState(false),
    [exportOpen, setExportOpen] = useState(false),
    [storageOpen, setStorageOpen] = useState(false),
    [syncOpen, setSyncOpen] = useState(false),
    [toast, setToast] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const saveRun = useRef(0);
  useEffect(() => {
    saveRun.current++;
    setSaveState("idle");
  }, [store, demo]);
  const items = demo ? samples : real;
  const connected = !!connection;
  const loadRun = useRef(0);
  const editSession = useRef(0);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(
      () => {
        setToast("");
        setUndo(null);
      },
      undo ? 8500 : 4500,
    );
    return () => clearTimeout(timer);
  }, [toast, undo]);

  async function load() {
    const run = ++loadRun.current;
    if (!store) {
      setReal([]);
      setDemo(true);
      setLoadError("");
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError("");
    try {
      const loaded = await store.load();
      if (run !== loadRun.current) return;
      setReal(loaded);
      setDemo(loaded.length === 0 && storage.getItem(STARTED_KEY) !== "1");
    } catch (cause) {
      if (run !== loadRun.current) return;
      const message = (cause as Error).message || "Unable to load your library.";
      // Keep the library readable from the copy saved on this device.
      const cached = connection?.mode === "github" ? readCache(storage) : null;
      if (cached) {
        setReal(cached);
        setDemo(false);
        setLoadError(
          `${message} Showing the copy saved on this device; changes are paused until it reloads.`,
        );
      } else setLoadError(message);
    } finally {
      if (run === loadRun.current) setLoading(false);
    }
  }
  useEffect(() => {
    if (store && store === alreadyLoaded.current) {
      alreadyLoaded.current = null;
      return;
    }
    load();
    // Reload only when the place the library is kept changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);

  useEffect(() => {
    const readSection = () => {
      setKind(sectionForHash.get(window.location.hash) || "home");
      setView("all");
      setQuery("");
    };
    readSection();
    window.addEventListener("hashchange", readSection);
    window.addEventListener("popstate", readSection);
    return () => {
      window.removeEventListener("hashchange", readSection);
      window.removeEventListener("popstate", readSection);
    };
  }, []);

  function navigateSection(next: string) {
    setKind(next);
    setView("all");
    setQuery("");
    const hash = `#${hashForSection.get(next) || "home"}`;
    if (window.location.hash !== hash) window.history.pushState(null, "", hash);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function openEditor(item?: Media, identifier = false, recommendation = false) {
    setFormError("");
    setEditing({
      item: item ? { ...item } : blankMedia(),
      session: ++editSession.current,
      identifier,
      recommendation,
    });
  }

  async function trackedUpdate(...args: Parameters<LibraryStore["update"]>) {
    if (!store) throw new Error("Connect a library before saving.");
    const run = ++saveRun.current;
    setSaveState("saving");
    try {
      const list = await store.update(...args);
      if (run === saveRun.current) setSaveState("saved");
      return list;
    } catch (e) {
      if (run === saveRun.current) setSaveState("error");
      throw e;
    }
  }
  /** Save one title to wherever the open library is kept, and return the stored copy. */
  async function persistItem(item: Media, repeatDate?: string, quickSave = false): Promise<Media> {
    const before = items.find((i) => i.id === item.id);
    if (!demo && (!store || loadError))
      throw new Error("Reload your library before making changes.");
    const now = new Date();
    let prior: Media | undefined, approved: Media | undefined;
    const change = (list: Media[]) => {
      prior = list.find((i) => i.id === item.id);
      return saveEdit(list, before, item, now, repeatDate, approved);
    };
    setUndo(null);
    for (;;) {
      try {
        const saved = demo
          ? change(samples)
          : await trackedUpdate(change, "Save “" + item.title + "”");
        if (demo) setSamples(saved);
        else setReal(saved);
        const stored = saved.find((entry) => entry.id === item.id)!;
        if (quickSave && stored !== prior) setUndo({ saved: stored, prior });
        return stored;
      } catch (cause) {
        if (!(cause instanceof EditConflict)) throw cause;
        const accepted = await new Promise<boolean>((resolve) =>
          setCollision({ conflict: cause, draft: item, resolve }),
        );
        setCollision(null);
        if (!accepted) throw new Error("No changes saved. Your draft is still open for review.");
        approved = cause.current;
      }
    }
  }

  async function undoLast() {
    if (!undo || busy) return;
    setBusy(true);
    setUndo(null);
    try {
      await updateLibrary((list) => undoEdit(list, undo.saved, undo.prior), "Undo last log");
      setToast("Update undone");
    } catch (cause) {
      setToast((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveFromEditor(item: Media) {
    setBusy(true);
    setFormError("");
    try {
      await persistItem(item);
      setEditing(null);
      setToast(demo ? "Updated in the sample library" : "Saved to your library");
    } catch (cause) {
      setFormError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function removeEdited() {
    if (!editing) return;
    const { id, title } = editing.item;
    setUndo(null);
    setBusy(true);
    try {
      if (demo) setSamples((previous) => previous.filter((sample) => sample.id !== id));
      else {
        if (!store || loadError) throw new Error("Reload your library before making changes.");
        setReal(
          await trackedUpdate(
            (list) => checkedRemove(list, items.find((i) => i.id === id) ?? editing.item),
            `Remove “${title}”`,
          ),
        );
      }
      setEditing(null);
      setToast("Title removed");
    } catch (cause) {
      setFormError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /** Save a change across the whole library in one step (used by Sync). */
  async function updateLibrary(change: (list: Media[]) => Media[], summary: string) {
    setUndo(null);
    if (demo) {
      setSamples(change(samples));
      return;
    }
    if (!store || loadError) throw new Error("Reload your library before syncing.");
    setReal(await trackedUpdate(change, summary));
  }

  async function importTitles(incoming: Media[]) {
    setUndo(null);
    if (demo) {
      setSamples((previous) => [...previous, ...incoming]);
      setToast(`${incoming.length} titles added to the sample library`);
      return;
    }
    if (!store || loadError) throw new Error("Reload your library before importing.");
    let added = 0;
    const saved = await trackedUpdate(
      (list) => {
        const result = importItems(list, incoming);
        added = result.added;
        return result.items;
      },
      `Import ${incoming.length} ${incoming.length === 1 ? "title" : "titles"}`,
    );
    setReal(saved);
    setToast(`${added} ${added === 1 ? "title" : "titles"} imported to your library`);
  }

  function showSample() {
    setUndo(null);
    setToast("");
    setDemo(true);
  }
  function startLibrary() {
    setUndo(null);
    storage.setItem(STARTED_KEY, "1");
    setDemo(false);
    navigateSection("home");
    setToast("Your library is ready. Add a title or import a list.");
  }

  function connectTo(next: Connection, loaded: Media[], loadedStore: LibraryStore) {
    writeConnection(storage, next);
    storage.setItem(STARTED_KEY, "1");
    ++loadRun.current;
    alreadyLoaded.current = loadedStore;
    setLoading(false);
    setLoadError("");
    setStore(loadedStore);
    setUndo(null);
    setConnection(next);
    setReal(loaded);
    setDemo(false);
    setStorageOpen(false);
    setToast(
      loaded.length
        ? `Library connected · ${loaded.length} ${loaded.length === 1 ? "title" : "titles"}`
        : "Library connected. Add a title or import a list.",
    );
  }

  function disconnect() {
    writeConnection(storage, null);
    setStore(null);
    setUndo(null);
    setConnection(null);
    setStorageOpen(false);
    setToast("Disconnected. Your saved library was not changed.");
  }

  const locked = loading || !!loadError || busy;
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        e.key !== "/" ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        locked ||
        document.querySelector("dialog[open]") ||
        (e.target instanceof HTMLElement &&
          (e.target.isContentEditable || e.target.closest("textarea,input,select")))
      )
        return;
      e.preventDefault();
      setQuick({});
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [locked]);
  const hub = useMemo(
    () => ({
      saveState: demo || loadError ? ("idle" as const) : saveState,
      storage: connection?.mode ?? ("none" as const),
      openStorage: () => setStorageOpen(true),
      locked,
      log: (item?: Media, mode?: LogMode) => {
        if (!locked) setQuick({ item, mode });
      },
    }),
    [connection, locked, demo, loadError, saveState],
  );
  const shared = {
    loading,
    error: loadError,
    demo,
    connected,
    onNavigate: navigateSection,
    onExport: () => setExportOpen(true),
    onSync: () => setSyncOpen(true),
    onStart: startLibrary,
    onRetry: load,
  };
  const openImport = () => setImportOpen(true);

  return (
    <HubContext.Provider value={hub}>
      <div className="app-shell bookshelf-mode">
        {kind === "home" ? (
          <Home
            {...shared}
            items={items}
            onEdit={openEditor}
            onPin={persistItem}
            onSave={async (item) => {
              const saved = await persistItem(item, undefined, true);
              setToast(demo ? "Updated in the sample library" : "Episode logged");
              return saved;
            }}
            onImport={openImport}
            onSample={showSample}
          />
        ) : kind === "stats" ? (
          <Statistics {...shared} items={items} onEdit={openEditor} />
        ) : kind === "diary" ? (
          <Diary {...shared} items={items} onEdit={openEditor} />
        ) : kind === "queue" ? (
          <Queue
            {...shared}
            items={items}
            onEdit={(item) => openEditor(item, false, true)}
            onSave={persistItem}
            onNotice={setToast}
            onUpdate={updateLibrary}
          />
        ) : kind === "book" ? (
          <Bookshelf
            {...shared}
            books={items.filter((item) => item.kind === "book")}
            query={query}
            shelf={view}
            onQuery={setQuery}
            onShelf={setView}
            onEdit={openEditor}
            onImport={openImport}
            onSample={showSample}
          />
        ) : kind === "movie" ? (
          <MovieGallery {...shared} items={items} onEdit={openEditor} onImport={openImport} />
        ) : kind === "tv" ? (
          <TVGallery
            {...shared}
            items={items}
            onEdit={openEditor}
            onSave={persistItem}
            onImport={openImport}
          />
        ) : (
          <Overview
            {...shared}
            items={items}
            onEdit={openEditor}
            onImport={openImport}
            onSample={showSample}
          />
        )}
        {quick && (
          <QuickLog
            items={items}
            initial={quick.item}
            mode={quick.mode}
            demo={demo}
            onClose={() => setQuick(null)}
            onEdit={(item) => {
              setQuick(null);
              openEditor(item);
            }}
            onSave={async (item, repeatDate) => {
              const finished =
                item.status === "finished" &&
                !items.some((i) => i.id === item.id && i.status === "finished");
              await persistItem(item, repeatDate, true);
              setQuick(null);
              setToast(
                finished
                  ? (demo ? "Sample · " : "") + "Finished " + item.title
                  : demo
                    ? "Updated in the sample library"
                    : "Saved to your library",
              );
            }}
          />
        )}
        {editing && (
          <MediaEditor
            key={editing.session}
            initial={editing.item}
            focusIdentifier={editing.identifier}
            focusRecommendation={editing.recommendation}
            existing={items.some((item) => item.id === editing.item.id)}
            demo={demo}
            busy={busy}
            error={formError}
            onClose={() => {
              if (!busy) setEditing(null);
            }}
            onRemove={removeEdited}
            onSave={saveFromEditor}
          />
        )}
        {importOpen && (
          <ImportDialog
            onStartLibrary={startLibrary}
            demo={demo}
            connected={connected}
            existing={items}
            onClose={() => setImportOpen(false)}
            onImport={importTitles}
          />
        )}
        {exportOpen && (
          <Modal title="Export your collection" onClose={() => setExportOpen(false)}>
            <ExportPanel
              items={items}
              demo={demo}
              onDownloaded={setToast}
              onEdit={(item) => {
                setExportOpen(false);
                openEditor(item, true);
              }}
              onSync={() => {
                setExportOpen(false);
                setSyncOpen(true);
              }}
            />
          </Modal>
        )}
        {syncOpen && (
          <SyncDialog
            items={items}
            demo={demo}
            onClose={() => setSyncOpen(false)}
            onUpdate={updateLibrary}
            onNotice={setToast}
          />
        )}
        {storageOpen && (
          <ConnectionDialog
            current={connection}
            onClose={() => setStorageOpen(false)}
            onConnected={connectTo}
            onDisconnect={disconnect}
          />
        )}
        {collision && (
          <Modal title="This title changed elsewhere" onClose={() => collision.resolve(false)}>
            <div className="editor-body">
              <p>
                Compare these changes to {collision.draft.title}. Other saved fields will be kept.
              </p>
              {collision.conflict.fields.map((key) => (
                <div className="log-conflict" key={key}>
                  <strong>{key}</strong>
                  <p>Saved · {JSON.stringify(collision.conflict.current[key]) ?? "Empty"}</p>
                  <p>Yours · {JSON.stringify(collision.draft[key]) ?? "Empty"}</p>
                </div>
              ))}
            </div>
            <div className="modal-actions">
              <button className="secondary" onClick={() => collision.resolve(false)}>
                Cancel save
              </button>
              <button className="primary" onClick={() => collision.resolve(true)}>
                Use my changes
              </button>
            </div>
          </Modal>
        )}
        <ReleaseNotice busy={locked || saveState === "saving"} />
        {toast && (
          <div className="toast" role="status">
            {undo?.saved.status === "finished" && undo.prior?.status !== "finished" ? (
              <Sparkles key={undo.saved.id} className="finish-glint" size={19} />
            ) : (
              <CheckCircle2 size={17} />
            )}
            {toast}{" "}
            {undo && (
              <button className="undo-log" disabled={busy} onClick={undoLast}>
                Undo
              </button>
            )}
          </div>
        )}
      </div>
    </HubContext.Provider>
  );
}
