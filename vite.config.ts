import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { cpSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { englishFacePreview } from "./scripts/local_english_faces";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import budgets from "./contracts/performance-budgets.v2.json";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));
const externalAssetRoot = resolve(
  process.env.HERO_RUSH_ASSET_ROOT || resolve(projectRoot, "..", "assets"),
);

function cardAssetFile(relative: string): string | null {
  let candidate: string;
  if (relative === "card-assets.manifest.json" || relative === "card-assets.preload.json") {
    candidate = resolve(externalAssetRoot, "current", relative);
  } else if (relative.startsWith("objects/")) {
    candidate = resolve(externalAssetRoot, "store", relative);
  } else {
    return null;
  }
  const allowedRoot = relative.startsWith("objects/")
    ? resolve(externalAssetRoot, "store")
    : resolve(externalAssetRoot, "current");
  return candidate.startsWith(`${allowedRoot}${sep}`) ? candidate : null;
}

function externalCardAssets() {
  const previews = englishFacePreview(externalAssetRoot);
  const middleware = (dev = false) => (request: { url?: string; socket: { remoteAddress?: string } }, response: {
    statusCode: number;
    setHeader(name: string, value: string): void;
    end(value?: string): void;
  }) => {
    let relative: string;
    try {
      relative = decodeURIComponent(request.url?.split("?", 1)[0] || "").replace(/^\/+/, "");
    } catch {
      response.statusCode = 400;
      return response.end();
    }
    const local = dev && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(request.socket.remoteAddress ?? "");
    if (relative.startsWith("local-en/")) {
      const original = local && previews.lookup(relative);
      if (!original) {
        response.statusCode = 404;
        return response.end();
      }
      response.setHeader("Content-Type", original.type);
      response.setHeader("Cache-Control", "private, no-cache");
      response.setHeader("X-Content-Type-Options", "nosniff");
      createReadStream(original.path).on("error", () => response.end()).pipe(response as never);
      return;
    }
    const file = cardAssetFile(relative);
    if (local && file && relative === "card-assets.manifest.json" && previews.available()) {
      const manifest = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {
        schemaVersion: 1, assetVersion: "local-only", basePath: "/card-assets",
        cards: Object.fromEntries(JSON.parse(readFileSync(resolve(projectRoot, "public/cards.json"), "utf8"))
          .cards.map(({ id }: { id: string }) => [id, { cardId: id, variants: {} }])),
      };
      previews.attach(manifest);
      response.setHeader("Content-Type", "application/json; charset=utf-8");
      response.setHeader("Cache-Control", "private, no-cache");
      return response.end(JSON.stringify(manifest));
    }
    // The Vite SPA fallback returns HTML with status 200 for missing images.
    // Keep this namespace strictly file-only so clients can try the next size.
    if (!file || !existsSync(file) || !statSync(file, { throwIfNoEntry: false })?.isFile()) {
      response.statusCode = 404;
      return response.end();
    }
    response.setHeader("Content-Type", extname(file) === ".json" ? "application/json; charset=utf-8" : "image/webp");
    response.setHeader(
      "Cache-Control",
      extname(file) === ".json"
        ? "public, max-age=0, must-revalidate"
        : "public, max-age=31536000, immutable",
    );
    createReadStream(file).on("error", () => response.end()).pipe(response as never);
  };
  return {
    name: "hero-rush-external-card-assets",
    configureServer(server: { middlewares: { use(path: string, handler: ReturnType<typeof middleware>): void } }) {
      server.middlewares.use("/card-assets", middleware(true));
    },
    configurePreviewServer(server: { middlewares: { use(path: string, handler: ReturnType<typeof middleware>): void } }) {
      server.middlewares.use("/card-assets", middleware());
    },
  };
}

function copyPublicWithoutLegacyCards() {
  return {
    name: "hero-rush-copy-public-without-legacy-cards",
    closeBundle() {
      const publicRoot = resolve(projectRoot, "public");
      const outputRoot = resolve(projectRoot, "dist");
      mkdirSync(outputRoot, { recursive: true });
      for (const entry of readdirSync(publicRoot, { withFileTypes: true })) {
        if (entry.name === "cards") continue;
        cpSync(resolve(publicRoot, entry.name), resolve(outputRoot, entry.name), {
          recursive: entry.isDirectory(),
          force: true,
        });
      }
    },
  };
}

function entryBundleBudget(): Plugin {
  return {
    name: "hero-rush-entry-budget",
    apply: "build",
    enforce: "post",
    generateBundle: {
      // Measure after Vite injects its module preload dependency map.
      order: "post",
      handler(_, bundle) {
        const scripts = new Set<string>();
        const styles = new Set<string>();
        const eagerModules = new Set<string>();
        let jsBytes = 0, jsGzip = 0, cssBytes = 0, cssGzip = 0;

        // Follow only static imports. Count shared files once and gzip each response separately.
        function visit(file: string) {
          const chunk = bundle[file];
          if (chunk?.type !== "chunk" || scripts.has(file)) return;
          scripts.add(file);
          jsBytes += Buffer.byteLength(chunk.code);
          jsGzip += gzipSync(chunk.code).length;
          for (const id of chunk.moduleIds) {
            const path = id.replaceAll("\\", "/");
            if (/\/src\/(?:i18n\/cards\/|pages\/BattlePageV2\b|components\/battle-v2\/BattleScreenV2\b|transport\/supabase\/client\b)/.test(path)
              || path.includes("/node_modules/@supabase/")) eagerModules.add(path);
          }
          for (const css of chunk.viteMetadata?.importedCss ?? []) styles.add(css);
          chunk.imports.forEach(visit);
        }
        for (const item of Object.values(bundle)) {
          if (item.type !== "chunk") continue;
          // Check every route, including lazy practice/replay chunks.
          for (const id of item.moduleIds) {
            const path = id.replaceAll("\\", "/");
            if (/\/game-core\/(?:dist\/index\.js|src\/(?:index\.ts|v2\/(?:index|kernel|cards\/.*|effects\/(?:atomicOps|runtime|registry))\.ts))$/.test(path)) {
              this.error(`Rules runtime in ${item.fileName}: ${path}. Use the public game-core/client entry.`);
            }
          }
          if (item.isEntry) visit(item.fileName);
        }
        if (!scripts.size) this.error("Cannot measure the initial bundle without an entry chunk.");
        for (const file of styles) {
          const asset = bundle[file];
          if (asset?.type !== "asset") this.error(`Missing entry stylesheet ${file}`);
          cssBytes += Buffer.byteLength(asset.source);
          cssGzip += gzipSync(asset.source).length;
        }

        const { entryJsGzipMaxBytes: jsLimit, entryCssGzipMaxBytes: cssLimit } = budgets;
        const summary = `JS (${scripts.size}) ${jsBytes} B, gzip ${jsGzip}/${jsLimit} B · `
          + `CSS (${styles.size}) ${cssBytes} B, gzip ${cssGzip}/${cssLimit} B`;
        this.info(summary);
        if (eagerModules.size) this.error(`Lazy modules found in the initial bundle: ${[...eagerModules].join(", ")}`);
        if (jsGzip > jsLimit || cssGzip > cssLimit) this.error(`Entry budget exceeded: ${summary}`);
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), externalCardAssets(), copyPublicWithoutLegacyCards(), entryBundleBudget()],
  base: "/",
  server: {
    port: 3000,
    open: false,
  },
  build: {
    outDir: "dist",
    copyPublicDir: false,
    // Keep the growing, independently updated card translations cacheable
    // without invalidating the detail panel or eagerly loading the catalog.
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.replaceAll("\\", "/").endsWith("/src/i18n/cards/expansion.ts")) return "expansion-text";
        },
      },
    },
    chunkSizeWarningLimit: 300,
  },
});
