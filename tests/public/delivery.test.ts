import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";

it("routes release assets through Cloudflare with no Worker and matching security and cache rules", async () => {
  const config = await readFile("wrangler.jsonc", "utf8");
  expect(config).not.toMatch(/"main"\s*:/);
  expect(config).toMatch(/"directory"\s*:\s*"\.\/dist\/site"/);
  expect(config).toMatch(/"not_found_handling"\s*:\s*"none"/);
  const headers = await readFile("src/public/assets/_headers", "utf8");
  expect(headers).toMatch(
    /\/\*\n +Content-Security-Policy: .*script-src 'self' https:\/\/static\.cloudflareinsights\.com/,
  );
  expect(headers).toContain("font-src 'self'");
  expect(headers).toContain(
    "connect-src 'self' https://cloudflareinsights.com",
  );
  expect(headers).toContain("X-Content-Type-Options: nosniff");
  expect(headers).toContain("Referrer-Policy: strict-origin-when-cross-origin");
  expect(headers).not.toMatch(/unsafe-inline|unsafe-eval/);
  for (const path of [
    "/",
    "/index.html",
    "/data/catalog.json",
    "/assets/site.css",
    "/assets/site.js",
  ]) {
    expect(headers).toContain(`\n${path}\n  Cache-Control: no-cache\n`);
  }
});
