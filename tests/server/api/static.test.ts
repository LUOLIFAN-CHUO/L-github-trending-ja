import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { startApp, tempDataDir } from "./helpers.ts";

// 束ねた app.js はテストごとの一時ディレクトリに置く（npm run build に頼らない）
async function appWithBundle() {
  const distDir = join(await tempDataDir(), "dist");
  await mkdir(distDir, { recursive: true });
  await writeFile(join(distDir, "app.js"), "console.log('bundle');");
  return (
    await startApp(await tempDataDir(), { staticRoots: { dist: distDir } })
  ).app;
}

describe("配信するパス（06 §3）", () => {
  it("/ は画面の HTML で、S-01 の全要素の data-id がある", async () => {
    const res = await (await appWithBundle()).request("/");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    const html = await res.text();
    const ids = [
      "S-01",
      ...Array.from(
        { length: 23 },
        (_, i) => `S-01.E-${String(i + 1).padStart(2, "0")}`,
      ),
    ];
    for (const id of ids) expect(html).toContain(`data-id="${id}"`);
    expect(html).not.toContain("data-review-aid");
    expect(html).not.toContain("cdn.jsdelivr.net");
  });

  it.each([
    ["/app.js", "javascript"],
    ["/styles/tokens.css", "text/css"],
    ["/styles/app.css", "text/css"],
    ["/fonts/style.css", "text/css"],
    ["/fonts/lxgwwenkaiscreen.css", "text/css"],
  ])("%s を配信する", async (path, type) => {
    const res = await (await appWithBundle()).request(path);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain(type);
  });

  it("書体のファイル（/fonts/files/*.woff2）を配信する", async () => {
    const app = await appWithBundle();
    const css = await (await app.request("/fonts/lxgwwenkaiscreen.css")).text();
    const file = /url\(['"]?\.\/(files\/[^'")]+\.woff2)/.exec(css)?.[1];
    expect(file).toBeDefined();
    const res = await app.request(`/fonts/${file}`);
    expect(res.status).toBe(200);
  });

  it.each([
    "/main.ts",
    "/styles/../main.ts",
    "/fonts/LICENSE",
    "/fonts/package.json",
    "/src/client/index.html",
  ])("配信するパスに無い %s は 404 E-NOT-FOUND", async (path) => {
    const res = await (await appWithBundle()).request(path);
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "E-NOT-FOUND",
    );
  });
});
