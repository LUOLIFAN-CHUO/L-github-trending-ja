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
  type TranslationEntry,
} from "./store.ts";
import { startJob, type JobResult } from "./job.ts";
import { extractExcerpt, fetchReadme } from "./readme.ts";
import { fetchTrending, isValidName, isValidOwner } from "./trending.ts";
import {
  DEFAULT_TRANSLATE_MODEL,
  finishTranslation,
  isChinese,
  sourceHash,
  translateTexts,
  type ClaudeClient,
  type Texts,
} from "./translate.ts";

export type AppDeps = {
  store: Store;
  fetch: typeof fetch;
  now: () => Date;
  log: (line: string) => void;
  /** API-04 の成功の後に JOB-01 を始めるか（05 API-04 Process 7）。既定は始める */
  runJob?: boolean;
  /** JOB-01 が終わった・止まったときに呼ぶ */
  onJobFinished?: (result: JobResult) => void;
  /** Claude API のクライアントを作る（05 §5）。作れないとき（認証情報が無い）は投げる */
  claude?: () => ClaudeClient;
  /** 翻訳に使うモデル（環境変数 TRANSLATE_MODEL。06 §4） */
  translateModel?: string;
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

// 05 冒頭「要求の出どころ」。手元の名前で来た要求だけ受ける（DNS rebinding を防ぐ）
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);
// 自分の画面から（same-origin）とアドレス欄から（none）だけ。Sec-Fetch-Site が無い（curl など）は通す
const ALLOWED_FETCH_SITES = new Set(["same-origin", "none"]);

// 06 §3 セキュリティのヘッダ。外の資源もインラインのスクリプトも使わない
const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy":
    "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

// 訳の失敗が続いたときの歯止め（05 API-03 Process 7）
const FAILURE_WINDOW_MS = 60_000;
const MAX_FAILURES = 3;

function listBody(s: Snapshot) {
  return { fetchedAt: s.fetchedAt, repos: s.repos };
}

export function createApp(deps: AppDeps): Hono {
  const { store, log } = deps;
  const app = new Hono();

  // 要求の出どころ（05 冒頭）。別の名前で届いた要求と、別のサイトのページからの API の要求は断る
  app.use("*", async (c, next) => {
    const url = new URL(c.req.url);
    if (!LOCAL_HOSTS.has(url.hostname)) {
      throw new ApiError(403, "E-FORBIDDEN", "Request from another host.");
    }
    if (c.req.path.startsWith("/api/")) {
      const site = c.req.header("sec-fetch-site");
      const origin = c.req.header("origin");
      if (
        (site !== undefined && !ALLOWED_FETCH_SITES.has(site)) ||
        (origin !== undefined && origin !== url.origin)
      ) {
        throw new ApiError(403, "E-FORBIDDEN", "Request from another site.");
      }
    }
    await next();
  });

  // 05 冒頭の共通ヘッダと 06 §3 のセキュリティのヘッダ。JSON の応答は charset まで書く
  app.use("*", async (c, next) => {
    await next();
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      c.res.headers.set(name, value);
    }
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
  let job: { stop(): void } | undefined;
  async function refresh(): Promise<Snapshot> {
    const repos = await fetchTrending(deps.fetch, log);
    const keys = new Set(repos.map(repoKey));
    const keep = <T>(entries: Record<string, T>) =>
      Object.fromEntries(
        Object.entries(entries).filter(([key]) => keys.has(key)),
      );
    // 新しい一覧にもある件の README・訳文だけを引き継ぐ（R-09-1, R-09-2）。
    // 書き込みの列の中で作り、先に並んでいた README・訳文の保存を取りこぼさない
    const fetchedAt = deps.now().toISOString();
    await store.update((current) => ({
      schemaVersion: 1,
      fetchedAt,
      repos,
      readmes: keep(current?.readmes ?? {}),
      translations: keep(current?.translations ?? {}),
    }));
    const next = store.get();
    if (!next) throw new Error("the refreshed list was not written");
    // 前の JOB-01 を止め、新しい一覧について始める。結果は待たない（API-04 Process 7）
    job?.stop();
    if (deps.runJob ?? true) {
      job = startJob(next.repos, {
        readme: (r) => readmeFor(r.owner, r.name),
        translation: (r) => translationFor(repoKey(r)),
        log,
        onFinished: deps.onJobFinished,
      });
    }
    return next;
  }
  app.post("/api/trending/refresh", async (c) => {
    inflight ??= refresh().finally(() => {
      inflight = null;
    });
    return c.json(listBody(await inflight));
  });

  // API-02 README の冒頭。1 件につき 1 回だけ取りに行き、保存して使い回す（R-05-7）
  // 同じ件に同時に来た要求（画面と JOB-01 を含む）は 1 つにまとめる（05 API-02・API-03 冪等性）
  const readmeInflight = new Map<string, Promise<ReadmeEntry>>();
  function readmeFor(owner: string, name: string): Promise<ReadmeEntry> {
    const key = repoKey({ owner, name });
    let pending = readmeInflight.get(key);
    if (!pending) {
      pending = loadReadme(owner, name).finally(() =>
        readmeInflight.delete(key),
      );
      readmeInflight.set(key, pending);
    }
    return pending;
  }
  async function loadReadme(owner: string, name: string): Promise<ReadmeEntry> {
    const key = repoKey({ owner, name });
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
    const entry = await readmeFor(owner, name);
    if (entry.status === "none") {
      throw new ApiError(
        404,
        "E-README-NOT-FOUND",
        "This repository has no README.",
      );
    }
    return c.json({ paragraphs: entry.paragraphs, truncated: entry.truncated });
  });

  // API-03 訳文。同じ原文は 1 回だけ訳して保存する（R-07-6）
  const translationInflight = new Map<string, Promise<TranslationEntry>>();
  // 件ごとの E-TRANSLATE-FAILED の時刻（メモリだけ）。直近 1 分に 3 回あれば呼ばない（05 API-03 Process 7）
  const translateFailures = new Map<string, number[]>();
  function recentFailures(key: string): number[] {
    const since = deps.now().getTime() - FAILURE_WINDOW_MS;
    return (translateFailures.get(key) ?? []).filter((t) => t > since);
  }
  function translationFor(key: string): Promise<TranslationEntry> {
    let pending = translationInflight.get(key);
    if (!pending) {
      pending = loadTranslation(key).finally(() =>
        translationInflight.delete(key),
      );
      translationInflight.set(key, pending);
    }
    return pending;
  }
  async function loadTranslation(key: string): Promise<TranslationEntry> {
    const snapshot = store.get();
    const repo = snapshot?.repos.find((r) => repoKey(r) === key);
    if (!snapshot || !repo) {
      throw new ApiError(
        404,
        "E-NOT-IN-LIST",
        "This repository is not in the saved list.",
      );
    }
    const readme = snapshot.readmes[key];
    const source: Texts = {
      description: repo.description,
      paragraphs: readme?.status === "ok" ? readme.paragraphs : [],
    };
    const truncated = readme?.status === "ok" && readme.truncated;
    const hash = sourceHash(source);
    const saved = snapshot.translations[key];
    if (saved?.sourceHash === hash) return saved;

    // 中国語の文は訳さない（R-07-2）。訳さない側は送らない（API-03 Process 7）
    const sendDescription =
      source.description !== null && !isChinese(source.description);
    const sendParagraphs =
      source.paragraphs.length > 0 && !isChinese(source.paragraphs.join("\n"));
    let result: Texts = source;
    const translated = sendDescription || sendParagraphs;
    if (translated) {
      const failures = recentFailures(key);
      if (failures.length >= MAX_FAILURES) {
        log(
          `[translate] ${key} E-TRANSLATE-FAILED skipped: ${failures.length} failures within 1 minute`,
        );
        throw new ApiError(502, "E-TRANSLATE-FAILED", "Translation failed.");
      }
      let out: Texts;
      try {
        out = await translateTexts(
          () => (deps.claude ?? missingClaude)(),
          deps.translateModel ?? DEFAULT_TRANSLATE_MODEL,
          key,
          {
            description: sendDescription ? source.description : null,
            paragraphs: sendParagraphs ? source.paragraphs : [],
          },
          log,
        );
      } catch (err) {
        if (err instanceof ApiError && err.code === "E-TRANSLATE-FAILED") {
          translateFailures.set(key, [...failures, deps.now().getTime()]);
        }
        throw err;
      }
      translateFailures.delete(key);
      result = {
        description: sendDescription ? out.description : source.description,
        paragraphs: sendParagraphs
          ? finishTranslation(out.paragraphs, truncated)
          : source.paragraphs,
      };
    }
    const entry: TranslationEntry = {
      sourceHash: hash,
      ...result,
      translated,
      translatedAt: deps.now().toISOString(),
    };
    // 今の一覧にある件だけ保存する（04 §6）
    await store.update((current) =>
      current && current.repos.some((r) => repoKey(r) === key)
        ? {
            ...current,
            translations: { ...current.translations, [key]: entry },
          }
        : current,
    );
    return entry;
  }
  app.get("/api/translation/:owner/:name", async (c) => {
    const { owner, name } = c.req.param();
    if (!isValidOwner(owner) || !isValidName(name)) {
      throw new ApiError(400, "E-VALIDATION", "Invalid owner or name.");
    }
    const entry = await translationFor(repoKey({ owner, name }));
    return c.json({
      description: entry.description,
      paragraphs: entry.paragraphs,
      translated: entry.translated,
    });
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

function missingClaude(): ClaudeClient {
  throw new ApiError(
    503,
    "E-TRANSLATE-AUTH",
    "Claude API client is not configured.",
  );
}
