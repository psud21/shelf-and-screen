import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // Relative asset paths, so the build works at any address, including a
  // GitHub Pages project path such as /shelf-and-screen/.
  base: "./",
  plugins: [
    react(),
    {
      name: "shelf-screen-version",
      apply: "build",
      generateBundle(_, bundle) {
        const entry = Object.values(bundle).find((file) => file.type === "chunk" && file.isEntry);
        if (entry)
          this.emitFile({
            type: "asset",
            fileName: "version.json",
            source: JSON.stringify({ entry: entry.fileName.split("/").pop() }),
          });
      },
    },
  ],
  server: { port: 5173, strictPort: false },
});
