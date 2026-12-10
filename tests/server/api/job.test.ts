import { stat } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ClaudeClient } from "../../../src/server/translate.ts";
import { loadSnapshot } from "../../../src/server/store.ts";
import { fakeFetch, fixture, html, startApp, tempDataDir } from "./helpers.ts";

type ParseParams = Parameters<ClaudeClient["messages"]["parse"]>[0];
const README_BASE = "https://api.github.com/repos/";
// 説明がある件（3 件目）の README を 500 にする。6 件目 mksglu/context-mode は固定データで説明を消してある
const FAILING = "https://api.github.com/repos/unslothai/unsloth/readme";

function fakeClaude() {
  const calls: ParseParams[] = [];
  const client = {
    messages: {
      parse: async (params: ParseParams) => {
        calls.push(params);
        const sent = JSON.parse(params.messages[0].content as string) as {
          description: string | null;
          paragraphs: string[];
        };
        return {
          stop_reason: "end_turn",
          parsed_output: {
            description: sent.description === null ? null : "中文简介",
            paragraphs: sent.paragraphs.map(() => "中文段落"),
          },
          usage: { input_tokens: 10, output_tokens: 20 },
        };
      },
    },
  } as unknown as ClaudeClient;
  return { client, calls };
}

/** GitHub の偽物。README は 200 ms 後に返し、同時に何本来ているかを数える */
function fakeGitHub(trending: () => string) {
  let active = 0;
  let maxActive = 0;
  const gh = fakeFetch(async (url) => {
    if (url === "https://github.com/trending") return html(trending());
    active++;
    maxActive = Math.max(maxActive, active);
    await new Promise((r) => setTimeout(r, 200));
    active--;
    return url === FAILING
      ? new Response("boom", { status: 500 })
      : new Response("An English paragraph.");
  });
  const readmeCalls = () =>
    gh.calls.filter((c) => c.url.startsWith(README_BASE)).map((c) => c.url);
  return { ...gh, readmeCalls, maxActive: () => maxActive };
}

async function withJob(trending: () => string, dir?: string) {
  const github = fakeGitHub(trending);
  const claude = fakeClaude();
  const finished: { done: number; failed: number; stopped: boolean }[] = [];
  const waiters: (() => void)[] = [];
  const started = await startApp(dir ?? (await tempDataDir()), {
    fetch: github.fetch,
    claude: () => claude.client,
    runJob: true,
    onJobFinished: (r) => {
      finished.push(r);
      waiters.shift()?.();
    },
  });
  const nextFinish = () => new Promise<void>((r) => waiters.push(r));
  return { ...started, github, claude, finished, nextFinish };
}

describe("JOB-01 裏の取得", () => {
  it("TC-28: 全件の README と訳を同時 3 件までで取り、README に失敗した件は訳さずに飛ばす", async () => {
    const dir = await tempDataDir();
    const { app, github, claude, finished, nextFinish, logs } = await withJob(
      () => fixture("trending.html"),
      dir,
    );
    const done = nextFinish();
    await app.request("/api/trending/refresh", { method: "POST" });
    await done;

    const saved = await loadSnapshot(dir, () => {});
    expect(Object.keys(saved!.readmes)).toHaveLength(11);
    expect(saved!.readmes["unslothai/unsloth"]).toBeUndefined();
    // README に失敗した件は説明だけで訳さない（README が取れてから訳し直すと 2 回分かかるため）
    expect(Object.keys(saved!.translations)).toHaveLength(11);
    expect(saved!.translations["unslothai/unsloth"]).toBeUndefined();
    expect(github.readmeCalls()).toHaveLength(12);
    expect(github.maxActive()).toBeLessThanOrEqual(3);
    expect(github.maxActive()).toBe(3);
    expect(claude.calls).toHaveLength(11);
    expect(finished).toEqual([{ done: 11, failed: 1, stopped: false }]);
    // 失敗の 1 行は API-02 の [github] の行だけ。JOB-01 は開始と終了だけを出す（06 §6）
    expect(logs.filter((l) => l.startsWith("[job]"))).toEqual([
      "[job] JOB-01 start: 12 repos",
      "[job] JOB-01 finished: 11 done, 1 failed",
    ]);
    expect(
      logs.some(
        (l) => l.includes("unslothai/unsloth") && l.includes("E-README-FAILED"),
      ),
    ).toBe(true);
  });

  it("TC-28: もう一度 API-04 を呼ぶと、前の JOB-01 は新しい要求を出さずに止まる", async () => {
    const { app, github, finished, nextFinish } = await withJob(() =>
      fixture("trending.html"),
    );
    const first = nextFinish();
    await app.request("/api/trending/refresh", { method: "POST" });
    await new Promise((r) => setTimeout(r, 50));
    expect(github.readmeCalls()).toHaveLength(3);
    const second = nextFinish();
    await app.request("/api/trending/refresh", { method: "POST" });
    await first;
    expect(finished[0].stopped).toBe(true);
    await second;
    // 止めた JOB-01 の 3 件は、新しい JOB-01 が同じ件をまとめて待つので重ねて要求しない
    expect(github.readmeCalls()).toHaveLength(12);
    expect(finished[1]).toEqual({ done: 11, failed: 1, stopped: false });
  });

  it("TC-29: 前の一覧にもあった 8 件は取り直さず、外れた 4 件の分は消える。ファイルは 1 MB 以下", async () => {
    let page = fixture("trending.html");
    const dir = await tempDataDir();
    const { app, github, claude, nextFinish } = await withJob(() => page, dir);
    let done = nextFinish();
    await app.request("/api/trending/refresh", { method: "POST" });
    await done;
    const readmeBefore = github.readmeCalls().length;
    const claudeBefore = claude.calls.length;

    page = fixture("trending-rotated.html");
    done = nextFinish();
    await app.request("/api/trending/refresh", { method: "POST" });
    await done;

    const newReadmes = github.readmeCalls().slice(readmeBefore);
    expect(newReadmes.sort()).toEqual(
      [1, 2, 3, 4]
        .map((i) => `${README_BASE}example-new/fresh-${i}/readme`)
        .concat(FAILING)
        .sort(),
    );
    expect(claude.calls.length - claudeBefore).toBe(4);
    const saved = await loadSnapshot(dir, () => {});
    const keys = saved!.repos.map((r) => `${r.owner}/${r.name}`);
    expect(keys).toHaveLength(12);
    // README に失敗し続けている 1 件は訳さない（TC-28）
    expect(Object.keys(saved!.translations).sort()).toEqual(
      keys.filter((k) => k !== "unslothai/unsloth").sort(),
    );
    expect(Object.keys(saved!.readmes).every((k) => keys.includes(k))).toBe(
      true,
    );
    expect((await stat(join(dir, "snapshot.json"))).size).toBeLessThan(
      1024 * 1024,
    );
  });

  it("TC-16（JOB-01 込み）: 表示側の要求と裏の取得が重なっても、その件の README の要求は 1 回", async () => {
    const { app, github, nextFinish } = await withJob(() =>
      fixture("trending.html"),
    );
    const done = nextFinish();
    await app.request("/api/trending/refresh", { method: "POST" });
    const res = await app.request("/api/readme/magnitudedev/magnitude");
    expect(res.status).toBe(200);
    await done;
    const again = await app.request("/api/readme/magnitudedev/magnitude");
    expect(again.status).toBe(200);
    expect(
      github.readmeCalls().filter((u) => u.includes("magnitudedev/magnitude")),
    ).toHaveLength(1);
  });

  it("TC-21（JOB-01 込み）: 表示側の要求と裏の取得が重なっても、その件の翻訳は 1 回", async () => {
    const { app, claude, nextFinish } = await withJob(() =>
      fixture("trending.html"),
    );
    const done = nextFinish();
    await app.request("/api/trending/refresh", { method: "POST" });
    await app.request("/api/readme/magnitudedev/magnitude");
    const res = await app.request("/api/translation/magnitudedev/magnitude");
    expect(res.status).toBe(200);
    await done;
    await app.request("/api/translation/magnitudedev/magnitude");
    const forFirst = claude.calls.filter((p) =>
      (p.messages[0].content as string).includes("inference engine"),
    );
    expect(forFirst).toHaveLength(1);
  });

  it("TC-15（JOB-01 込み）: 同時の更新 3 つは一覧の要求 1 回で、JOB-01 も 1 つだけ", async () => {
    const { app, github, finished, nextFinish } = await withJob(() =>
      fixture("trending.html"),
    );
    const done = nextFinish();
    const results = await Promise.all(
      [1, 2, 3].map(() =>
        Promise.resolve(
          app.request("/api/trending/refresh", { method: "POST" }),
        ),
      ),
    );
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    await done;
    expect(
      github.calls.filter((c) => c.url === "https://github.com/trending"),
    ).toHaveLength(1);
    expect(finished).toHaveLength(1);
  });

  it("上限に当たったら残りの件の README は取らずに訳だけ行う", async () => {
    let calls = 0;
    const gh = fakeFetch(async (url) => {
      if (url === "https://github.com/trending")
        return html(fixture("trending.html"));
      calls++;
      return new Response("limited", {
        status: 403,
        headers: {
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": "1796873420",
        },
      });
    });
    const claude = fakeClaude();
    let finish: () => void = () => {};
    const done = new Promise<void>((r) => (finish = r));
    const dir = await tempDataDir();
    const { app } = await startApp(dir, {
      fetch: gh.fetch,
      claude: () => claude.client,
      runJob: true,
      onJobFinished: () => finish(),
    });
    await app.request("/api/trending/refresh", { method: "POST" });
    await done;
    expect(calls).toBeLessThanOrEqual(3);
    // 説明の無い mksglu/context-mode は README も無いので訳す文が無い
    expect(claude.calls).toHaveLength(11);
  });
});
