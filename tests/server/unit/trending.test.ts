import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseTrending } from "../../../src/server/trending.ts";

const fixture = (name: string) =>
  readFileSync(new URL(`../../fixtures/${name}`, import.meta.url), "utf8");

function article(href: string, extra = ""): string {
  return `<article class="Box-row"><h2><a href="${href}">x</a></h2>${extra}</article>`;
}

describe("一覧の読み取り（API-04 Process 4・5）", () => {
  it("TC-01: 12 件を掲載順に読み、1 件目の各項目が取れる", () => {
    const repos = parseTrending(fixture("trending.html"));
    expect(repos).toHaveLength(12);
    expect(repos[0]).toEqual({
      owner: "magnitudedev",
      name: "magnitude",
      description:
        "Open source inference engine that spreads models across your GPU, RAM, and SSD so they run on everyday Macs and PCs. Works on Apple Silicon, NVIDIA, AMD, Intel, or just a CPU.",
      language: "Rust",
      stars: 14930,
      starsToday: 1598,
    });
    expect(repos.map((r) => `${r.owner}/${r.name}`).slice(0, 3)).toEqual([
      "magnitudedev/magnitude",
      "BitterSecurity/Decepticon",
      "unslothai/unsloth",
    ]);
  });

  it("TC-01: 説明の無い件は description が null、言語の無い件は language が null", () => {
    const repos = parseTrending(fixture("trending.html"));
    expect(repos[5]).toMatchObject({
      owner: "mksglu",
      name: "context-mode",
      description: null,
    });
    expect(repos[7]).toMatchObject({
      owner: "langbot-app",
      name: "LangBot",
      language: null,
    });
  });

  it("TC-02: article.Box-row の無いページは 0 件", () => {
    expect(parseTrending(fixture("trending-empty.html"))).toEqual([]);
  });

  it("読めない件・制約に合わない件・重なる件は飛ばす", () => {
    const html = [
      article("/a/one"),
      article("/not-a-repo"),
      article("/bad owner/x"),
      article("/a/.."),
      article("/a/one"),
      article("/b/two"),
    ].join("");
    expect(parseTrending(html).map((r) => `${r.owner}/${r.name}`)).toEqual([
      "a/one",
      "b/two",
    ]);
  });

  it("スター数が読めなければ 0、説明は 1,000 文字で切る、100 件を超えた分は捨てる", () => {
    const long = "🌊".repeat(1200);
    const many = Array.from({ length: 105 }, (_, i) =>
      article(`/o/r${i}`, i === 0 ? `<p>${long}</p>` : ""),
    ).join("");
    const repos = parseTrending(many);
    expect(repos).toHaveLength(100);
    expect(repos[0]).toMatchObject({ stars: 0, starsToday: 0 });
    expect(Array.from(repos[0].description ?? "")).toHaveLength(1000);
  });
});
