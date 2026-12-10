import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fakeFetch,
  fixture,
  hang,
  html,
  startApp,
  tempDataDir,
} from "./helpers.ts";
import { loadSnapshot } from "../../../src/server/store.ts";

const README_URL = "https://api.github.com/repos/magnitudedev/magnitude/readme";
type ErrorBody = { error: { code: string; details?: Record<string, unknown> } };

afterEach(() => vi.useRealTimers());

/** 一覧を更新済みの状態にする。README の応答は readme() で決める */
async function refreshed(
  readme: (init: RequestInit | undefined) => Response | Promise<Response>,
) {
  const dir = await tempDataDir();
  const gh = fakeFetch((url, init) =>
    url === "https://github.com/trending"
      ? html(fixture("trending.html"))
      : readme(init),
  );
  const started = await startApp(dir, { fetch: gh.fetch });
  await started.app.request("/api/trending/refresh", { method: "POST" });
  const readmeCalls = () =>
    gh.calls.filter((c) => c.url.startsWith("https://api.github.com/"));
  return { ...started, dir, gh, readmeCalls };
}

const markdown = (
  body: string,
  status = 200,
  headers: Record<string, string> = {},
) => new Response(body, { status, headers });

describe("API-02 README の冒頭取得", () => {
  it("TC-16: 1 回だけ取りに行って保存し、起動し直しても取り直さない", async () => {
    const { app, dir, gh, readmeCalls } = await refreshed(() =>
      markdown(fixture("readme-magnitude.md")),
    );

    const first = await app.request("/api/readme/magnitudedev/magnitude");
    const second = await app.request("/api/readme/magnitudedev/magnitude");
    const restarted = await startApp(dir, { fetch: gh.fetch });
    const third = await restarted.app.request(
      "/api/readme/magnitudedev/magnitude",
    );

    const bodies = await Promise.all(
      [first, second, third].map((r) => r.json()),
    );
    expect([first.status, second.status, third.status]).toEqual([
      200, 200, 200,
    ]);
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[2]).toEqual(bodies[0]);
    expect((bodies[0] as { paragraphs: string[] }).paragraphs[0]).toMatch(
      /^Magnitude is an open source/,
    );
    expect(readmeCalls().map((c) => c.url)).toEqual([README_URL]);
    const headers = new Headers(readmeCalls()[0].init?.headers);
    expect(headers.get("accept")).toBe("application/vnd.github.raw+json");
    expect(headers.get("user-agent")).toBe("github-trending-viewer");
    const saved = await loadSnapshot(dir, () => {});
    expect(saved?.readmes["magnitudedev/magnitude"]).toMatchObject({
      status: "ok",
      truncated: true,
    });
  });

  it("同時に 2 つ来ても GitHub への要求は 1 回", async () => {
    const { app, readmeCalls } = await refreshed(
      () => new Promise((r) => setTimeout(() => r(markdown("Hello.")), 30)),
    );
    const [a, b] = await Promise.all([
      app.request("/api/readme/magnitudedev/magnitude"),
      app.request("/api/readme/magnitudedev/magnitude"),
    ]);
    expect(await a.json()).toEqual(await b.json());
    expect(readmeCalls()).toHaveLength(1);
  });

  it("TC-17: README が無ければ 404 E-README-NOT-FOUND。無いことも保存し、取り直さない", async () => {
    const { app, dir, readmeCalls } = await refreshed(() =>
      markdown('{"message":"Not Found"}', 404),
    );
    for (let i = 0; i < 2; i++) {
      const res = await app.request("/api/readme/magnitudedev/magnitude");
      expect(res.status).toBe(404);
      expect(((await res.json()) as ErrorBody).error.code).toBe(
        "E-README-NOT-FOUND",
      );
    }
    expect(readmeCalls()).toHaveLength(1);
    expect(
      (await loadSnapshot(dir, () => {}))?.readmes["magnitudedev/magnitude"],
    ).toMatchObject({
      status: "none",
      paragraphs: [],
    });
  });

  it("TC-18: 上限なら 503 E-GITHUB-RATE-LIMITED と待ち分。保存しない", async () => {
    // startApp の now は 2026-12-10T00:41:00Z。その 24 分 1 秒後に戻る
    const reset = String(Date.parse("2026-12-10T01:05:01Z") / 1000);
    const { app, readmeCalls } = await refreshed(() =>
      markdown("rate limited", 403, {
        "x-ratelimit-remaining": "0",
        "x-ratelimit-reset": reset,
      }),
    );
    for (let i = 0; i < 2; i++) {
      const res = await app.request("/api/readme/magnitudedev/magnitude");
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({
        error: {
          code: "E-GITHUB-RATE-LIMITED",
          message: expect.any(String),
          details: { retryAfterMinutes: 25 },
        },
      });
    }
    expect(readmeCalls()).toHaveLength(2);
  });

  it("TC-19: 500 は 502 E-README-FAILED。保存せず、次も取りに行く", async () => {
    const { app, dir, readmeCalls } = await refreshed(() =>
      markdown("boom", 500),
    );
    for (let i = 0; i < 2; i++) {
      const res = await app.request("/api/readme/magnitudedev/magnitude");
      expect(res.status).toBe(502);
      expect(((await res.json()) as ErrorBody).error.code).toBe(
        "E-README-FAILED",
      );
    }
    expect(readmeCalls()).toHaveLength(2);
    expect((await loadSnapshot(dir, () => {}))?.readmes).toEqual({});
  });

  it("TC-19: 応答しなければ 10 秒で E-README-FAILED", async () => {
    const { app } = await refreshed((init) => hang(init));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const pending = Promise.resolve(
      app.request("/api/readme/magnitudedev/magnitude"),
    );
    await vi.advanceTimersByTimeAsync(10_000);
    const res = await pending;
    expect(res.status).toBe(502);
    expect(((await res.json()) as ErrorBody).error.code).toBe(
      "E-README-FAILED",
    );
  });

  it.each([
    "/api/readme/a/b%20c",
    "/api/readme/a%2Fb/c",
    `/api/readme/${"o".repeat(40)}/x`,
  ])("TC-20: %s は 400 E-VALIDATION で、外へは要求しない", async (path) => {
    const { app, readmeCalls } = await refreshed(() => markdown("x"));
    const res = await app.request(path);
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error.code).toBe("E-VALIDATION");
    expect(readmeCalls()).toHaveLength(0);
  });

  it("TC-20: name が .. の要求は URL の正規化で別のパスになり、404 E-NOT-FOUND で外へは要求しない", async () => {
    const { app, readmeCalls } = await refreshed(() => markdown("x"));
    const res = await app.request("/api/readme/a/..");
    expect(res.status).toBe(404);
    expect(((await res.json()) as ErrorBody).error.code).toBe("E-NOT-FOUND");
    expect(readmeCalls()).toHaveLength(0);
  });

  it("一覧に無い件も返すが、保存はしない", async () => {
    const { app, dir } = await refreshed(() => markdown("Hello."));
    const res = await app.request("/api/readme/someone/else");
    expect(res.status).toBe(200);
    expect((await loadSnapshot(dir, () => {}))?.readmes).toEqual({});
  });
});

describe("README の本文の大きさ（05 API-02 Process 3）", () => {
  it("終わらない本文でも 512 KB で読むのをやめ、冒頭を返す", async () => {
    const encoder = new TextEncoder();
    let first = true;
    const endless = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            controller.enqueue(
              encoder.encode(
                first ? "Intro paragraph.\n\n" : "word ".repeat(10_000),
              ),
            );
            first = false;
          },
        }),
      );
    const { app } = await refreshed(endless);

    const res = await app.request("/api/readme/magnitudedev/magnitude");

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      paragraphs: string[];
      truncated: boolean;
    };
    expect(body.paragraphs[0]).toBe("Intro paragraph.");
    expect(body.truncated).toBe(true);
  });
});
