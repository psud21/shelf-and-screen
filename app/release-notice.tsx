import { useEffect, useState } from "react";
import { RefreshCw, X } from "lucide-react";

// Check the public build manifest only. Never reload a session automatically.
export default function ReleaseNotice({ busy }: { busy: boolean }) {
  const [build, setBuild] = useState("");
  const [dismissed, dismiss] = useState(false);
  useEffect(() => {
    if (!import.meta.env.PROD || dismissed) return;
    const current = document
      .querySelector<HTMLScriptElement>('script[type="module"][src]')
      ?.src.split("/")
      .pop();
    if (!current) return;
    const controller = new AbortController();
    let checked = 0;
    async function check() {
      if (document.hidden || Date.now() - checked < 60000) return;
      checked = Date.now();
      try {
        const r = await fetch("./version.json", {
          cache: "no-store",
          credentials: "omit",
          signal: controller.signal,
        });
        if (!r.ok) return;
        const { entry } = await r.json();
        if (typeof entry === "string" && /^index-[\w-]+\.js$/.test(entry))
          setBuild(entry === current ? "" : entry);
      } catch {
        /* An offline library remains usable without a release check. */
      }
    }
    void check();
    const timer = setInterval(check, 30 * 60 * 1000);
    document.addEventListener("visibilitychange", check);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [dismissed]);
  if (!build || dismissed) return null;
  function refresh() {
    if (busy || document.querySelector("dialog[open]")) return;
    if (
      document.querySelector(".queue-composer") &&
      !window.confirm("Reload and discard the open recommendation draft?")
    )
      return;
    const url = new URL(location.href);
    url.searchParams.set("v", build);
    location.replace(url.href);
  }
  return (
    <div className="release-notice" role="status">
      <span>New version available</span>
      <button disabled={busy} onClick={refresh}>
        <RefreshCw size={14} /> Refresh
      </button>
      <button aria-label="Dismiss update" onClick={() => dismiss(true)}>
        <X size={15} />
      </button>
    </div>
  );
}
