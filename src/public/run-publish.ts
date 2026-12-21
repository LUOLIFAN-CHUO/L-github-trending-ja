import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createClaudeClient } from "../server/translate.ts";
import { buildSite, SITE_ROOT } from "./build-site.ts";
import { CATALOG_PATH, parseCatalog } from "./catalog.ts";
import type { Catalog } from "./catalog.ts";
import { prepareCatalog } from "./publish.ts";
import { readCatalog } from "./read-catalog.ts";
import { translateForLocales } from "./translate.ts";
import type { TranslationUsage } from "./translate.ts";
import { fetchPublicReadmes, fetchPublicTrending } from "./upstream.ts";

type JobState = {
  result: "candidate" | "published" | "partial" | "skipped" | "failed";
  stage?: string;
  lastPublishedDate: string | null;
  date?: string;
  versionId?: string;
  repoCount?: number;
  readmeFailures?: number;
  translationFailures?: number;
  trendingRequests?: number;
  readmeRequests?: number;
  readmeRateLimited?: boolean;
  usage?: TranslationUsage;
  authFailed?: boolean;
};

const stateFile = fileURLToPath(
  new URL("../../dist/publish-state.json", import.meta.url),
);

export async function readPrevious(
  url: string,
  initial: boolean,
  fetchFn = fetch,
) {
  const previous = await readCatalog(fetchFn, url);
  if (previous.status === "ok") return previous.catalog;
  if (initial && previous.status === "empty") return null;
  throw new Error("Previous catalog is missing or invalid");
}

export async function verifyPublicCatalog(
  url: string,
  expected: Catalog,
  { fetchFn = fetch, timeoutMs = 60_000, pauseMs = 3_000 } = {},
): Promise<boolean> {
  const deadline = AbortSignal.timeout(timeoutMs);
  const candidate = JSON.stringify(expected);
  const freshFetch: typeof fetch = (request, options) =>
    fetchFn(request, {
      ...options,
      cache: "no-store",
      headers: { "Cache-Control": "no-cache" },
      signal: AbortSignal.any(
        options?.signal ? [deadline, options.signal] : [deadline],
      ),
    });
  while (!deadline.aborted) {
    const published = await readCatalog(freshFetch, url);
    if (
      published.status === "ok" &&
      JSON.stringify(published.catalog) === candidate
    )
      return true;
    await delay(pauseMs, undefined, { signal: deadline }).catch(() => {});
  }
  return false;
}

export function wranglerVersionId(
  output: string,
  expectedWorker?: string,
): string | null {
  let id = null;
  for (const line of output.trim().split("\n").filter(Boolean)) {
    const entry = JSON.parse(line);
    if (
      entry.type === "deploy" &&
      (!expectedWorker || entry.worker_name === expectedWorker) &&
      typeof entry.version_id === "string" &&
      /^[A-Za-z0-9-]{1,100}$/.test(entry.version_id)
    ) {
      id = entry.version_id;
    }
  }
  return id;
}

function catalogUrl() {
  const origin = new URL(process.env.PUBLIC_SITE_URL ?? "");
  if (
    origin.protocol !== "https:" ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  ) {
    throw new Error("Expected an HTTPS PUBLIC_SITE_URL origin");
  }
  return new URL(CATALOG_PATH, origin).href;
}

async function save(state: JobState) {
  await mkdir(resolve(SITE_ROOT, ".."), { recursive: true });
  await writeFile(stateFile, JSON.stringify(state));
}

async function load(): Promise<JobState | undefined> {
  try {
    return JSON.parse(await readFile(stateFile, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

async function prepare() {
  const state: JobState = {
    result: "failed",
    stage: "config",
    lastPublishedDate: null,
  };
  try {
    if (
      process.env.DEPLOY_CONFIGURED !== "true" ||
      !process.env.ANTHROPIC_API_KEY ||
      !process.env.GITHUB_OUTPUT
    ) {
      throw new Error("Missing job configuration");
    }
    const url = catalogUrl();
    state.stage = "previous";
    const previous = await readPrevious(url, process.env.INITIAL === "true");
    state.lastPublishedDate = previous?.editions[0].date ?? null;

    let client: ReturnType<typeof createClaudeClient> | undefined;
    state.trendingRequests = 0;
    state.readmeRequests = 0;
    state.stage = "generation";
    const result = await prepareCatalog(
      previous,
      {
        now: () => new Date(),
        trending: () =>
          fetchPublicTrending((input, options) => {
            state.trendingRequests!++;
            return fetch(input, options);
          }),
        readmes: (repos) =>
          fetchPublicReadmes(repos, {
            readToken: process.env.TRENDING_READ_TOKEN,
            onRateLimit: () => {
              state.readmeRateLimited = true;
            },
            fetchFn: (input, options) => {
              state.readmeRequests!++;
              return fetch(input, options);
            },
          }),
        translate: (original, wanted) =>
          translateForLocales(
            (client ??= createClaudeClient()),
            original,
            wanted,
          ),
      },
      { retryReadmes: process.env.RETRY_READMES === "true" },
    );

    if (result.status === "failed") {
      const { status: _status, ...failure } = result;
      Object.assign(state, failure);
    } else if (result.status === "skipped") {
      state.result = "skipped";
      state.date = result.date;
      state.stage = undefined;
    } else {
      state.stage = "build";
      const { catalog, status: _status, ...stats } = result;
      Object.assign(state, stats);
      await buildSite(
        new TextEncoder().encode(JSON.stringify(catalog) + "\n"),
        SITE_ROOT,
        process.env.WEB_ANALYTICS_TOKEN,
      );
      await appendFile(process.env.GITHUB_OUTPUT, "publish=true\n");
      state.result = "candidate";
      state.stage = undefined;
    }
  } catch {
    // 実行状態だけを記録し、外部応答や設定値を出さない。
  }
  await save(state);
  if (state.result === "failed") {
    console.error(`Publication preparation failed (${state.stage}).`);
    process.exitCode = 1;
  }
}

async function verify() {
  const state = await load();
  if (!state || state.result !== "candidate")
    throw new Error("No prepared candidate");
  state.stage = "verification";
  state.result = "failed";
  try {
    const output = await readFile(
      process.env.WRANGLER_OUTPUT_FILE_PATH ?? "",
      "utf8",
    );
    const versionId = wranglerVersionId(
      output,
      process.env.CLOUDFLARE_WORKER_NAME,
    );
    if (!versionId) throw new Error("Missing deployment identifier");
    state.versionId = versionId;
    const candidate = parseCatalog(
      await readFile(join(SITE_ROOT, "data/catalog.json")),
    );
    if (await verifyPublicCatalog(catalogUrl(), candidate)) {
      state.result =
        state.readmeFailures || state.translationFailures
          ? "partial"
          : "published";
      state.lastPublishedDate = candidate.editions[0].date;
      state.stage = undefined;
    }
  } catch {
    // 版 ID を保持して、提供元の管理画面で確認できるようにする。
  }
  await save(state);
  if (state.result === "failed") {
    console.error("The deployed catalog could not be confirmed.");
    process.exitCode = 1;
  }
}

export function renderPublishSummary(state?: JobState): string {
  const labels = {
    candidate: "失敗",
    published: "成功",
    partial: "一部成功",
    skipped: "スキップ",
    failed: "失敗",
  };
  const result = state?.result ?? "failed";
  const stage =
    result === "candidate"
      ? "deployment"
      : (state?.stage ?? (state ? undefined : "setup"));
  const rows = [
    ["結果", labels[result]],
    ["最終公開日（日本時間）", state?.lastPublishedDate ?? "—"],
    ["対象日（日本時間）", state?.date ?? "—"],
    ["対象件数", state?.repoCount ?? 0],
    ["README 失敗", state?.readmeFailures ?? 0],
    ["翻訳が揃わなかった件数", state?.translationFailures ?? 0],
    ["GitHub 一覧要求", state?.trendingRequests ?? 0],
    ["GitHub README 要求", state?.readmeRequests ?? 0],
    ["翻訳 API 要求", state?.usage?.requests ?? 0],
    ["入力トークン", state?.usage?.inputTokens ?? 0],
    ["出力トークン", state?.usage?.outputTokens ?? 0],
  ];
  if (stage) rows.push(["失敗した段階", stage]);
  if (state?.readmeRateLimited)
    rows.push(["GitHub README", "利用制限のため新規取得を停止"]);
  if (state?.versionId) rows.push(["配信版 ID", state.versionId]);
  if (state?.authFailed)
    rows.push(["翻訳 API 認証", "失敗したため以降の翻訳要求を停止"]);
  return [
    "## 公開版の日次更新",
    "",
    "| 項目 | 結果 |",
    "| --- | --- |",
    ...rows.map(([key, value]) => `| ${key} | ${value} |`),
    "",
  ].join("\n");
}

async function report() {
  const summary = renderPublishSummary(await load());
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
  console.log(summary);
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  const phase = process.argv[2];
  if (
    process.argv.length !== 3 ||
    (phase !== "prepare" && phase !== "verify" && phase !== "report")
  ) {
    console.error("Usage: npm run publish:site -- <prepare|verify|report>");
    process.exitCode = 1;
  } else {
    try {
      await { prepare, verify, report }[phase]();
    } catch {
      console.error(`Publication phase failed (${phase}).`);
      process.exitCode = 1;
    }
  }
}
