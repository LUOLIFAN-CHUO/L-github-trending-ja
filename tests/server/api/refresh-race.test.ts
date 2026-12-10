import { rename } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { createApp } from "../../../src/server/app.ts";
import { createStore, loadSnapshot } from "../../../src/server/store.ts";
import { fakeFetch, fixture, html, tempDataDir } from "./helpers.ts";

const KEY = "magnitudedev/magnitude";

describe("API-04 と保存の書き込みが重なったとき（R-09-2、N-05）", () => {
  it("書き込み待ちの README を、更新が古い内容で上書きしない", async () => {
    const dir = await tempDataDir();
    const log = () => {};
    // 2 回目の書き込み（README の保存）だけ、release() まで rename を止める
    let renames = 0;
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    let blocked = false;
    const store = createStore({
      dir,
      initial: await loadSnapshot(dir, log),
      log,
      rename: async (from, to) => {
        renames++;
        if (renames === 2) {
          blocked = true;
          await gate;
        }
        await rename(from, to);
      },
    });
    const gh = fakeFetch((url) =>
      url === "https://github.com/trending"
        ? html(fixture("trending.html"))
        : new Response(fixture("readme-magnitude.md")),
    );
    const app = createApp({
      store,
      fetch: gh.fetch,
      now: () => new Date("2026-12-10T00:41:00.000Z"),
      log,
      runJob: false,
    });
    await app.request("/api/trending/refresh", { method: "POST" });

    const readme = app.request(`/api/readme/${KEY}`);
    while (!blocked) await new Promise((r) => setTimeout(r, 1));
    const again = app.request("/api/trending/refresh", { method: "POST" });
    await new Promise((r) => setTimeout(r, 20));
    release();
    await Promise.all([readme, again]);

    expect(store.get()?.readmes[KEY]?.status).toBe("ok");
    expect((await loadSnapshot(dir, log))?.readmes[KEY]?.status).toBe("ok");
    // 保存した README があるので、もう一度 GitHub へは行かない
    await app.request(`/api/readme/${KEY}`);
    expect(
      gh.calls.filter((c) => c.url.startsWith("https://api.github.com/")),
    ).toHaveLength(1);
  });
});
