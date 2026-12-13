import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

// Render the actual screens with sample data, without a browser, storage or network.
const server = await createServer({
  server: { middlewareMode: true, hmr: false },
  appType: "custom",
});
try {
  const { demoItems: items } = await server.ssrLoadModule("/lib/demo.ts");
  async function render(name, props = {}) {
    const View = (await server.ssrLoadModule("/app/" + name + ".tsx")).default;
    return renderToStaticMarkup(
      h(View, {
        items,
        books: items.filter((i) => i.kind === "book"),
        demo: true,
        query: "",
        shelf: "all",
        loading: false,
        error: "",
        connected: false,
        onEdit() {},
        onSave() {},
        onClose() {},
        onNavigate() {},
        ...props,
      }),
    );
  }
  for (const name of [
    "home",
    "bookshelf",
    "movie-gallery",
    "tv-gallery",
    "overview",
    "queue",
    "diary",
    "statistics",
  ]) {
    const html = await render(name);
    assert.match(html, /href="#diary"/, name);
    assert.match(html, /aria-label="Log a title"/, name);
    if (name === "home") {
      assert.match(html, /Library tools/);
      assert.match(html, /Find a book, movie or show/);
      assert.match(html, /From your queue/);
    }
    assert.match(html, /href="#stats"/);
    if (name === "statistics") {
      for (const label of [
        "Favorite directors",
        "Your ratings",
        "Reading pace",
        "Cinema by decade",
        "Taste over time",
        "Series progress",
        "Who knows your taste?",
      ])
        assert.ok(html.includes(label));
    }
    if (name === "bookshelf") assert.match(html, /Shelf finish/);
    if (name === "diary") assert.match(html, /Monthly finishes/);
  }
  assert.match(await render("quick-log"), /Search your library/);
  const progress = await render("quick-log", { initial: items[0] });
  assert.match(progress, /290 pages left/);
  assert.match(progress, /Save progress/);
  const watch = await render("quick-log", { initial: items[2] });
  assert.match(watch, /Save watch/);
  assert.match(watch, /Start watching/);
  assert.match(watch, /Date watched/);
  assert.match(watch, /Adjust rating/);
  assert.match(watch, /Help me decide/);
  assert.doesNotMatch(watch, /Save for later/);
  const repeat = await render("quick-log", { initial: items[7], mode: "repeat" });
  assert.match(repeat, /Save rewatch/);
  assert.match(repeat, /rating-current/);
  assert.match(repeat, /original finish date/);
  const empty = await render("diary", { items: [] });
  assert.match(empty, /No dated entries/);
} finally {
  await server.close();
}
