import { describe, expect, it } from "vitest";
import { fakeFetch, fixture, html, startApp, tempDataDir } from "./helpers.ts";

type ErrorBody = { error: { code: string } };

async function makeApp() {
  const gh = fakeFetch(() => html(fixture("trending.html")));
  const started = await startApp(await tempDataDir(), { fetch: gh.fetch });
  return { ...started, gh };
}

describe("別のサイトからの要求を断る（05 冒頭「要求の出どころ」、N-03）", () => {
  it("Host が localhost・127.0.0.1 でなければ 403 E-FORBIDDEN（DNS rebinding）", async () => {
    const { app, gh } = await makeApp();
    for (const [path, init] of [
      ["http://evil.example:8787/api/trending", undefined],
      ["http://evil.example:8787/", undefined],
      ["http://evil.example:8787/api/trending/refresh", { method: "POST" }],
    ] as const) {
      const res = await app.request(path, init);
      expect(res.status).toBe(403);
      expect(((await res.json()) as ErrorBody).error.code).toBe("E-FORBIDDEN");
    }
    expect(gh.calls).toHaveLength(0);
  });

  it("別のサイトのページからの API の要求は 403 E-FORBIDDEN で、外へは要求しない（CSRF）", async () => {
    const { app, gh } = await makeApp();
    const cases: [string, RequestInit][] = [
      [
        "/api/trending/refresh",
        { method: "POST", headers: { "Sec-Fetch-Site": "cross-site" } },
      ],
      [
        "/api/trending/refresh",
        { method: "POST", headers: { Origin: "https://evil.example" } },
      ],
      [
        "/api/trending/refresh",
        { method: "POST", headers: { "Sec-Fetch-Site": "same-site" } },
      ],
      ["/api/readme/a/b", { headers: { "Sec-Fetch-Site": "cross-site" } }],
      [
        "/api/translation/a/b",
        { headers: { Origin: "http://localhost:3000" } },
      ],
    ];
    for (const [path, init] of cases) {
      const res = await app.request(path, init);
      expect(res.status).toBe(403);
      expect(((await res.json()) as ErrorBody).error.code).toBe("E-FORBIDDEN");
    }
    expect(gh.calls).toHaveLength(0);
  });

  it("自分の画面から（same-origin）・アドレス欄から（none）・127.0.0.1 の要求は通す", async () => {
    const { app } = await makeApp();
    const ok = [
      await app.request("http://localhost:8787/api/trending/refresh", {
        method: "POST",
        headers: {
          "Sec-Fetch-Site": "same-origin",
          Origin: "http://localhost:8787",
        },
      }),
      await app.request("http://127.0.0.1:8787/api/trending", {
        headers: { "Sec-Fetch-Site": "none" },
      }),
      await app.request("http://localhost:8787/"),
    ];
    expect(ok.map((r) => r.status)).toEqual([200, 200, 200]);
  });
});

describe("セキュリティのヘッダ（06 §3）", () => {
  it("画面を他のページに埋め込ませず、読み込む先を自分だけにする", async () => {
    const { app } = await makeApp();
    for (const path of ["/", "/api/trending"]) {
      const res = await app.request(path);
      expect(res.headers.get("Content-Security-Policy")).toBe(
        "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      );
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
    }
  });
});
