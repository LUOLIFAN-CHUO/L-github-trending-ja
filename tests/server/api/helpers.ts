import { readFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp, type AppDeps } from "../../../src/server/app.ts";
import { createStore, loadSnapshot } from "../../../src/server/store.ts";

export const fixture = (name: string) =>
  readFileSync(new URL(`../../fixtures/${name}`, import.meta.url), "utf8");

/** テストごとの保存の置き場所（本人のファイルには触れない） */
export async function tempDataDir(): Promise<string> {
  return join(
    await mkdtemp(join(tmpdir(), "gtv-api-")),
    "github-trending-viewer",
  );
}

export type FetchCall = { url: string; init: RequestInit | undefined };
type Handler = (
  url: string,
  init: RequestInit | undefined,
) => Response | Promise<Response>;

/** fetch の差し替え。呼ばれた URL を記録する */
export function fakeFetch(handler: Handler) {
  const calls: FetchCall[] = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

/** signal が止められるまで応答しない */
export function hang(init: RequestInit | undefined): Promise<Response> {
  return new Promise((_, reject) => {
    init?.signal?.addEventListener("abort", () =>
      reject(new DOMException("aborted", "AbortError")),
    );
  });
}

export function html(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "text/html" },
  });
}

/** 起動と同じ手順（保存を読み込んでからアプリを作る）でアプリを作る */
export async function startApp(dir: string, deps: Partial<AppDeps> = {}) {
  const logs: string[] = [];
  const log = (line: string) => logs.push(line);
  const store = createStore({
    dir,
    initial: await loadSnapshot(dir, log),
    log,
  });
  const app = createApp({
    store,
    fetch: deps.fetch ?? fakeFetch(() => html("unexpected", 500)).fetch,
    now: deps.now ?? (() => new Date("2026-12-10T00:41:00.000Z")),
    log,
    // JOB-01 は止めておく（TC-16 の前提）。裏の取得を確かめる試験だけ runJob: true を渡す
    runJob: false,
    ...deps,
  });
  return { app, store, logs };
}
