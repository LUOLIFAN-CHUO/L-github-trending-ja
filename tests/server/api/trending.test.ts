import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fakeFetch,
  fixture,
  hang,
  html,
  startApp,
  tempDataDir,
} from "./helpers.ts";

const NOW = new Date("2026-12-10T00:41:00.000Z");
type ErrorBody = {
  error: { code: string; message: string; details?: Record<string, unknown> };
};

afterEach(() => vi.useRealTimers());

describe("API-04 一覧の更新", () => {
  it("TC-10: github.com/trending を 1 回だけ読み、12 件を返して保存する", async () => {
    const dir = await tempDataDir();
    const gh = fakeFetch(() => html(fixture("trending.html")));
    const { app } = await startApp(dir, { fetch: gh.fetch, now: () => NOW });

    const res = await app.request("/api/trending/refresh", { method: "POST" });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      fetchedAt: string;
      repos: { owner: string }[];
    };
    expect(body.fetchedAt).toBe(NOW.toISOString());
    expect(body.repos).toHaveLength(12);
    expect(body.repos[0]).toMatchObject({
      owner: "magnitudedev",
      name: "magnitude",
      stars: 14930,
    });
    expect(gh.calls.map((c) => c.url)).toEqual(["https://github.com/trending"]);
    const headers = new Headers(gh.calls[0].init?.headers);
    expect(headers.get("user-agent")).toBe("github-trending-viewer");
    expect(headers.get("accept")).toBe("text/html");

    const again = await startApp(dir, { fetch: gh.fetch });
    const saved = (await (
      await again.app.request("/api/trending")
    ).json()) as typeof body;
    expect(saved).toEqual(body);
  });

  it("TC-12: 失敗した更新は保存せず、前の一覧が残る", async () => {
    const dir = await tempDataDir();
    let status = 200;
    const gh = fakeFetch(() =>
      html(status === 200 ? fixture("trending.html") : "busy", status),
    );
    const { app } = await startApp(dir, { fetch: gh.fetch });
    const first = await (
      await app.request("/api/trending/refresh", { method: "POST" })
    ).json();

    status = 503;
    const res = await app.request("/api/trending/refresh", { method: "POST" });
    expect(res.status).toBe(502);
    expect(((await res.json()) as ErrorBody).error.code).toBe(
      "E-UPSTREAM-STATUS",
    );

    expect(await (await app.request("/api/trending")).json()).toEqual(first);
    const restarted = await startApp(dir);
    expect(await (await restarted.app.request("/api/trending")).json()).toEqual(
      first,
    );
  });

  it("TC-13: 応答しなければ 10 秒で E-UPSTREAM-UNREACHABLE", async () => {
    vi.useFakeTimers();
    const gh = fakeFetch((_, init) => hang(init));
    const { app } = await startApp(await tempDataDir(), { fetch: gh.fetch });

    const pending = Promise.resolve(
      app.request("/api/trending/refresh", { method: "POST" }),
    );
    await vi.advanceTimersByTimeAsync(9_999);
    let settled = false;
    void pending.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    const res = await pending;
    expect(res.status).toBe(502);
    expect(((await res.json()) as ErrorBody).error.code).toBe(
      "E-UPSTREAM-UNREACHABLE",
    );
  });

  it("TC-13: 接続を拒まれたらすぐに E-UPSTREAM-UNREACHABLE", async () => {
    const gh = fakeFetch(() => Promise.reject(new TypeError("fetch failed")));
    const { app, logs } = await startApp(await tempDataDir(), {
      fetch: gh.fetch,
    });
    const res = await app.request("/api/trending/refresh", { method: "POST" });
    expect(res.status).toBe(502);
    expect(((await res.json()) as ErrorBody).error.code).toBe(
      "E-UPSTREAM-UNREACHABLE",
    );
    expect(logs.some((l) => l.includes("E-UPSTREAM-UNREACHABLE"))).toBe(true);
  });

  it("TC-14: 503 は E-UPSTREAM-STATUS（details.status）、件の無いページは E-UPSTREAM-PARSE", async () => {
    const down = await startApp(await tempDataDir(), {
      fetch: fakeFetch(() => html("busy", 503)).fetch,
    });
    const r1 = await down.app.request("/api/trending/refresh", {
      method: "POST",
    });
    expect(r1.status).toBe(502);
    expect(await r1.json()).toEqual({
      error: {
        code: "E-UPSTREAM-STATUS",
        message: expect.any(String),
        details: { status: 503 },
      },
    });

    const empty = await startApp(await tempDataDir(), {
      fetch: fakeFetch(() => html(fixture("trending-empty.html"))).fetch,
    });
    const r2 = await empty.app.request("/api/trending/refresh", {
      method: "POST",
    });
    expect(r2.status).toBe(502);
    expect(await r2.json()).toEqual({
      error: { code: "E-UPSTREAM-PARSE", message: expect.any(String) },
    });
  });

  it("TC-15: 同時の 3 つの更新は GitHub への要求 1 回にまとまり、同じ結果を返す", async () => {
    const gh = fakeFetch(
      () =>
        new Promise((resolve) =>
          setTimeout(() => resolve(html(fixture("trending.html"))), 50),
        ),
    );
    const { app } = await startApp(await tempDataDir(), { fetch: gh.fetch });

    const responses = await Promise.all(
      [1, 2, 3].map(() =>
        app.request("/api/trending/refresh", { method: "POST" }),
      ),
    );
    const bodies = await Promise.all(responses.map((r) => r.json()));

    expect(responses.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[2]).toEqual(bodies[0]);
    expect(gh.calls).toHaveLength(1);
  });

  it("TC-27: 保存の書き込みに失敗したら 500 E-INTERNAL", async () => {
    const dir = await tempDataDir();
    const { app, store } = await startApp(dir, {
      fetch: fakeFetch(() => html(fixture("trending.html"))).fetch,
    });
    vi.spyOn(store, "replace").mockRejectedValue(new Error("disk full"));
    const res = await app.request("/api/trending/refresh", { method: "POST" });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      error: { code: "E-INTERNAL", message: expect.any(String) },
    });
  });
});

describe("API-01 保存した一覧の取得", () => {
  it("TC-11: 保存が無ければ 404 E-NO-DATA、外へは要求しない", async () => {
    const gh = fakeFetch(() => html(fixture("trending.html")));
    const { app } = await startApp(await tempDataDir(), { fetch: gh.fetch });
    const res = await app.request("/api/trending");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: "E-NO-DATA", message: expect.any(String) },
    });
    expect(gh.calls).toHaveLength(0);
  });

  it("TC-11: 更新の後は何度開いても、起動し直しても、外へ要求せず同じものを返す", async () => {
    const dir = await tempDataDir();
    const gh = fakeFetch(() => html(fixture("trending.html")));
    const { app } = await startApp(dir, { fetch: gh.fetch, now: () => NOW });
    const refreshed = await (
      await app.request("/api/trending/refresh", { method: "POST" })
    ).json();

    const a = await (await app.request("/api/trending")).json();
    const b = await (await app.request("/api/trending")).json();
    const restarted = await startApp(dir, { fetch: gh.fetch });
    const c = await (await restarted.app.request("/api/trending")).json();

    expect([a, b, c]).toEqual([refreshed, refreshed, refreshed]);
    expect(gh.calls).toHaveLength(1);
  });
});
