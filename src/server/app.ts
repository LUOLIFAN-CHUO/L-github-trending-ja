import { serve } from "@hono/node-server";
import type { ServerType } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ApiError, errorResponse } from "./errors.ts";
import {
  repoKey,
  type ReadmeEntry,
  type Snapshot,
  type Store,
} from "./store.ts";
import { extractExcerpt, fetchReadme } from "./readme.ts";
import { fetchTrending, isValidName, isValidOwner } from "./trending.ts";

export type AppDeps = {
  store: Store;
  fetch: typeof fetch;
  now: () => Date;
  log: (line: string) => void;
  /** API-04 の成功の後に呼ぶ（JOB-01 を始める。05 API-04 Process 7） */
  onRefreshed?: (snapshot: Snapshot) => void;
  /** 配信するファイルの置き場所（06 §3）。テストで束ねた JS の場所を差し替える */
  staticRoots?: Partial<StaticRoots>;
};

type StaticRoots = { client: string; dist: string; fonts: string };

const DEFAULT_ROOTS: StaticRoots = {
  client: fileURLToPath(new URL("../client/", import.meta.url)),
  dist: fileURLToPath(new URL("../../dist/client/", import.meta.url)),
  fonts: fileURLToPath(
    new URL("../../node_modules/lxgw-wenkai-screen-webfont/", import.meta.url),
  ),
};

// 書体は style.css と、それが読む 4 つの CSS と、files/ の woff2 だけを出す
const FONT_PATH =
  /^\/fonts\/(style\.css|lxgwwenkai[a-z]*\.css|files\/[A-Za-z0-9._-]+\.woff2)$/;

function listBody(s: Snapshot) {
  return { fetchedAt: s.fetchedAt, repos: s.repos };
}

export function createApp(deps: AppDeps): Hono {
  const { store, log } = deps;
  const app = new Hono();

  // 05 冒頭の共通ヘッダ。JSON の応答は charset まで書く
  app.use("*", async (c, next) => {
    await next();
    if (c.res.headers.get("Content-Type") === "application/json") {
      c.res.headers.set("Content-Type", "application/json; charset=utf-8");
    }
  });
  app.use("/api/*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });

  // API-01 保存した一覧の取得。外へは要求しない（R-01-3）
  app.get("/api/trending", (c) => {
    const snapshot = store.get();
    if (!snapshot)
      throw new ApiError(404, "E-NO-DATA", "Nothing has been fetched yet.");
    return c.json(listBody(snapshot));
  });

  // API-04 一覧の更新。取得中にもう一度来たら同じ結果を待つ（R-08-2）
  let inflight: Promise<Snapshot> | null = null;
  async function refresh(): Promise<Snapshot> {
    const repos = await fetchTrending(deps.fetch, log);
    const keys = new Set(repos.map(repoKey));
    const keep = <T>(entries: Record<string, T>) =>
      Object.fromEntries(
        Object.entries(entries).filter(([key]) => keys.has(key)),
      );
    const previous = store.get();
    // 新しい一覧にもある件の README・訳文だけを引き継ぐ（R-09-1, R-09-2）
    const next: Snapshot = {
      schemaVersion: 1,
      fetchedAt: deps.now().toISOString(),
      repos,
      readmes: keep(previous?.readmes ?? {}),
      translations: keep(previous?.translations ?? {}),
    };
    await store.replace(next);
    deps.onRefreshed?.(next);
    return next;
  }
  app.post("/api/trending/refresh", async (c) => {
    inflight ??= refresh().finally(() => {
      inflight = null;
    });
    return c.json(listBody(await inflight));
  });

  // API-02 README の冒頭。1 件につき 1 回だけ取りに行き、保存して使い回す（R-05-7）
  const readmeInflight = new Map<string, Promise<ReadmeEntry>>();
  async function loadReadme(owner: string, name: string): Promise<ReadmeEntry> {
    const key = `${owner}/${name}`;
    const saved = store.get()?.readmes[key];
    if (saved) return saved;
    const fetched = await fetchReadme(deps.fetch, owner, name, deps.now, log);
    const entry: ReadmeEntry =
      fetched.status === "ok"
        ? {
            status: "ok",
            ...extractExcerpt(fetched.markdown),
            fetchedAt: deps.now().toISOString(),
          }
        : {
            status: "none",
            paragraphs: [],
            truncated: false,
            fetchedAt: deps.now().toISOString(),
          };
    // 今の一覧にある件だけ保存する（古い一覧の件は書かない。04 §6）
    await store.update((current) =>
      current && current.repos.some((r) => repoKey(r) === key)
        ? { ...current, readmes: { ...current.readmes, [key]: entry } }
        : current,
    );
    return entry;
  }
  app.get("/api/readme/:owner/:name", async (c) => {
    const { owner, name } = c.req.param();
    if (!isValidOwner(owner) || !isValidName(name)) {
      throw new ApiError(400, "E-VALIDATION", "Invalid owner or name.");
    }
    const key = `${owner}/${name}`;
    let pending = readmeInflight.get(key);
    if (!pending) {
      pending = loadReadme(owner, name).finally(() =>
        readmeInflight.delete(key),
      );
      readmeInflight.set(key, pending);
    }
    const entry = await pending;
    if (entry.status === "none") {
      throw new ApiError(
        404,
        "E-README-NOT-FOUND",
        "This repository has no README.",
      );
    }
    return c.json({ paragraphs: entry.paragraphs, truncated: entry.truncated });
  });

  // 配信するパス（06 §3）。表に無いものは notFound へ
  const roots = { ...DEFAULT_ROOTS, ...deps.staticRoots };
  app.get("/", serveStatic({ path: join(roots.client, "index.html") }));
  app.get("/app.js", serveStatic({ path: join(roots.dist, "app.js") }));
  app.get("/styles/:file{(tokens|app)\\.css}", (c, next) =>
    serveStatic({ path: join(roots.client, "styles", c.req.param("file")) })(
      c,
      next,
    ),
  );
  app.get("/fonts/*", (c, next) => {
    if (!FONT_PATH.test(c.req.path)) return next();
    return serveStatic({
      path: join(roots.fonts, c.req.path.slice("/fonts/".length)),
    })(c, next);
  });

  app.notFound((c) =>
    errorResponse(c, new ApiError(404, "E-NOT-FOUND", "No such path.")),
  );

  app.onError((err, c) => {
    if (err instanceof ApiError) return errorResponse(c, err);
    log(`[error] ${c.req.method} ${c.req.path}: ${err.message}`);
    return errorResponse(
      c,
      new ApiError(500, "E-INTERNAL", "Unexpected server error."),
    );
  });

  return app;
}

/** 127.0.0.1 だけで待ち受ける（N-03、06 §1） */
export function listen(app: Hono, port: number): Promise<ServerType> {
  return new Promise((resolve) => {
    const server = serve(
      { fetch: app.fetch, port, hostname: "127.0.0.1" },
      () => resolve(server),
    );
  });
}
