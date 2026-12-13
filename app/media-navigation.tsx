import {
  ChartNoAxesColumn,
  BookOpen,
  BookMarked,
  Plus,
  Clapperboard,
  Cloud,
  HardDrive,
  House,
  LibraryBig,
  Link2,
  ListOrdered,
  Rows3,
  Tv,
} from "lucide-react";
import Modal from "./modal";
import { useState, type MouseEvent } from "react";
import { useHub } from "./hub-context";
import "./connection-dialog.css";

export const sections = [
  { id: "home", label: "Home", short: "Home", hash: "home", Icon: House },
  { id: "book", label: "Books", short: "Books", hash: "books", Icon: BookOpen },
  { id: "movie", label: "Movies", short: "Movies", hash: "movies", Icon: Clapperboard },
  { id: "tv", label: "TV", short: "TV", hash: "tv", Icon: Tv },
  { id: "queue", label: "Queue", short: "Queue", hash: "queue", Icon: ListOrdered },
  { id: "diary", label: "Diary", short: "Diary", hash: "diary", Icon: BookMarked },
  { id: "stats", label: "Stats", short: "Stats", hash: "stats", Icon: ChartNoAxesColumn },
  { id: "all", label: "All titles", short: "All", hash: "overview", Icon: Rows3 },
];
const storageNames = { github: "GitHub", browser: "This browser", none: "Connect library" };
const storageIcons = { github: Cloud, browser: HardDrive, none: Link2 };

export default function MediaNavigation({
  current,
  onNavigate,
}: {
  current: string;
  onNavigate: (kind: string) => void;
}) {
  const { storage, openStorage, log, locked, saveState } = useHub();
  const status = { idle: "", saving: "Saving…", saved: "Saved", error: "Save failed" }[saveState];
  const [browse, setBrowse] = useState(false);
  const library = sections.filter((s) => ["all", "book", "movie", "tv", "stats"].includes(s.id));
  const StorageIcon = storageIcons[storage];
  // Let the browser handle modified clicks (new tab, new window) on its own.
  const go = (id: string) => (event: MouseEvent) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    onNavigate(id);
  };
  return (
    <header className="bs-header">
      <div className="bs-header-inner">
        <a className="bs-brand" href="#home" onClick={go("home")}>
          <span className="brand-emblem" aria-hidden="true">
            <LibraryBig size={16} strokeWidth={1.5} />
          </span>
          <span className="brand-wordmark">
            Shelf <span>&</span> Screen
          </span>
        </a>
        <nav className="bs-topnav" aria-label="Media sections">
          {sections.map((section) => (
            <a
              key={section.id}
              href={`#${section.hash}`}
              aria-current={section.id === current ? "page" : undefined}
              onClick={go(section.id)}
            >
              {section.label}
            </a>
          ))}
        </nav>
        <button
          className="nav-log"
          type="button"
          aria-label="Log a title"
          disabled={locked}
          onClick={() => log()}
        >
          <Plus size={16} /> Log
        </button>
        <button
          type="button"
          className={`bs-storage ${storage === "none" ? "needs-setup" : ""}`}
          aria-label={`Library storage: ${storageNames[storage]} ${status}`}
          disabled={saveState === "saving"}
          title="Where your library is kept"
          onClick={openStorage}
        >
          <StorageIcon size={14} />
          <span>{storageNames[storage]}</span>
          {status && (
            <span className={"save-dot " + saveState} role="status" title={status}>
              <span className="sr-only">{status}</span>
            </span>
          )}
        </button>
      </div>
      {/* On phones the sections move to a tab bar along the bottom edge. */}
      <nav className="bs-tabbar" aria-label="Sections">
        {["home", "library", "log", "queue", "diary"].map((id) => {
          if (id === "log")
            return (
              <button className="mobile-log" key={id} disabled={locked} onClick={() => log()}>
                <Plus size={20} />
                Log
              </button>
            );
          if (id === "library")
            return (
              <button
                key={id}
                aria-current={library.some((s) => s.id === current) ? "page" : undefined}
                onClick={() => setBrowse(true)}
              >
                <LibraryBig size={19} />
                Library
              </button>
            );
          const { hash, short, Icon } = sections.find((s) => s.id === id)!;
          return (
            <a
              key={id}
              href={"#" + hash}
              aria-current={id === current ? "page" : undefined}
              onClick={go(id)}
            >
              <Icon size={19} strokeWidth={1.6} />
              <span>{short}</span>
            </a>
          );
        })}
      </nav>
      {browse && (
        <Modal title="Browse your library" onClose={() => setBrowse(false)}>
          <div className="editor-body">
            {library.map(({ id, label, Icon }) => (
              <button
                className="secondary"
                key={id}
                onClick={() => {
                  setBrowse(false);
                  onNavigate(id);
                }}
              >
                <Icon size={17} />
                {label}
              </button>
            ))}
          </div>
        </Modal>
      )}
    </header>
  );
}
