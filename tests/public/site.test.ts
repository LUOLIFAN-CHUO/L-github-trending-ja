import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { buildSite } from "../../src/public/build-site.ts";
import { createPreviewApp } from "../../src/public/preview-site.ts";

it("builds an allowlisted static release with a validated catalog, assets and local font", async () => {
  const base = await mkdtemp(join(tmpdir(), "public-site-test-"));
  try {
    const output = join(base, "site");
    const bytes = await readFile("tests/fixtures/public-catalog.json");
    await buildSite(bytes, output);
    expect((await readdir(output)).sort()).toEqual([
      "_headers",
      "assets",
      "data",
      "fonts",
      "index.html",
    ]);
    expect((await readdir(join(output, "assets"))).sort()).toEqual([
      "site.css",
      "site.js",
    ]);
    expect(await readdir(join(output, "fonts", "files"))).not.toHaveLength(0);

    const app = createPreviewApp(output);
    const html = await (await app.request("/")).text();
    expect(html).toContain('src="/assets/site.js"');
    expect(html).toContain('href="/fonts/style.css"');
    expect(html).not.toMatch(
      /data-review-aid|ANTHROPIC_API_KEY|CLOUDFLARE_API_TOKEN/,
    );
    const bundle = await (await app.request("/assets/site.js")).text();
    expect(bundle).not.toMatch(
      /ANTHROPIC_API_KEY|CLOUDFLARE_API_TOKEN|api\.anthropic\.com/,
    );
    expect((await app.request("/fonts/style.css")).status).toBe(200);
    expect(await (await app.request("/data/catalog.json")).json()).toEqual(
      JSON.parse(bytes.toString("utf8")),
    );
    for (const path of [
      "/missing",
      "/.env",
      "/package.json",
      "/tests/fixtures/public-catalog.json",
    ]) {
      expect((await app.request(path)).status).toBe(404);
    }

    await expect(buildSite(Buffer.from("{ broken"), output)).rejects.toThrow();
    expect(await readFile(join(output, "data", "catalog.json"))).toEqual(bytes);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
