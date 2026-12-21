import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSite } from "../../src/public/build-site.ts";
import { renderPublishSummary } from "../../src/public/run-publish.ts";

const base = {
  lastPublishedDate: "2026-12-10",
  repoCount: 30,
  date: "2026-12-11",
  readmeFailures: 2,
  translationFailures: 1,
  trendingRequests: 1,
  readmeRequests: 29,
  usage: { requests: 15, inputTokens: 777, outputTokens: 444 },
  versionId: "released-v1",
  authFailed: true,
};

describe("F-16 publication summary", () => {
  it.each([
    ["published", "成功"],
    ["partial", "一部成功"],
    ["skipped", "スキップ"],
    ["failed", "失敗"],
    ["candidate", "失敗"],
  ] as const)(
    "reports %s without credential or raw provider output",
    (result, label) => {
      const state = {
        result,
        ...base,
        unrelatedProviderField: "test-credential-marker",
      };
      const summary = renderPublishSummary(state);
      expect(summary).toContain(`結果 | ${label}`);
      expect(summary).toContain("最終公開日（日本時間） | 2026-12-10");
      expect(summary).toContain("対象件数 | 30");
      expect(summary).toContain("README 失敗 | 2");
      expect(summary).toContain("翻訳 API 要求 | 15");
      expect(summary).toContain("入力トークン | 777");
      expect(summary).toContain("出力トークン | 444");
      expect(summary).toContain("配信版 ID | released-v1");
      expect(summary).not.toContain("test-credential-marker");
    },
  );

  it("keeps setup failures visible when generation never starts", () => {
    expect(renderPublishSummary()).toContain("失敗した段階 | setup");
  });

  it("reports GitHub throttling separately from unavailable excerpts", () => {
    const summary = renderPublishSummary({
      ...base,
      result: "failed",
      stage: "readmes",
      readmeRateLimited: true,
    });
    expect(summary).toContain("GitHub README | 利用制限");
    expect(renderPublishSummary({ ...base, result: "partial" })).not.toContain(
      "利用制限",
    );
  });
});

it("emits only the optional public analytics identifier in the static site", async () => {
  const root = await mkdtemp(join(tmpdir(), "public-analytics-test-"));
  try {
    const output = join(root, "site");
    const catalog = await readFile("tests/fixtures/public-catalog.json");
    await buildSite(catalog, output, "abc0123456789");
    const index = await readFile(join(output, "index.html"), "utf8");
    expect(index).toContain(
      'src="https://static.cloudflareinsights.com/beacon.min.js"',
    );
    expect(index).toContain(`data-cf-beacon='{"token":"abc0123456789"}'`);
    expect(index).not.toMatch(/ANTHROPIC_API_KEY|CLOUDFLARE_API_TOKEN/);
    expect(await readFile(join(output, "data/catalog.json"))).toEqual(catalog);
    await expect(
      buildSite(catalog, output, "invalid' <tag>"),
    ).rejects.toThrow();
    expect(await readFile(join(output, "index.html"), "utf8")).toEqual(index);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
