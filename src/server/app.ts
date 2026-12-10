import { serve } from "@hono/node-server";
import type { ServerType } from "@hono/node-server";
import { Hono } from "hono";
import { ApiError, errorResponse } from "./errors.ts";
import { repoKey, type Snapshot, type Store } from "./store.ts";
import { fetchTrending } from "./trending.ts";

export type AppDeps = {
  store: Store;
  fetch: typeof fetch;
  now: () => Date;
  log: (line: string) => void;
  /** API-04 の成功の後に呼ぶ（JOB-01 を始める。05 API-04 Process 7） */
  onRefreshed?: (snapshot: Snapshot) => void;
};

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
