import { describe, expect, it } from "vitest";
import {
  extractExcerpt,
  retryAfterMinutes,
} from "../../../src/server/readme.ts";
import { fixture } from "../api/helpers.ts";

const total = (paragraphs: string[]) =>
  paragraphs.reduce((n, p) => n + Array.from(p).length, 0);

describe("README の冒頭の取り出し（R-05-1、API-02 Process 5）", () => {
  it("TC-03: 見出しとバッジを除き、本文の段落だけを取る", () => {
    const md = [
      "# Title",
      "",
      "[![build](https://img.shields.io/badge/build-passing-green.svg)](https://ci.example.com) ![logo](logo.png)",
      "",
      "First paragraph with a [link](https://example.com) and `code`.",
      "",
      "Second   paragraph\nwraps here.",
    ].join("\n");
    expect(extractExcerpt(md)).toEqual({
      paragraphs: [
        "First paragraph with a link and code.",
        "Second paragraph wraps here.",
      ],
      truncated: false,
    });
  });

  it("TC-03: 実際の README（2026-12-10 の magnitudedev/magnitude）は HTML のかたまりを除いた本文から始まる", () => {
    const { paragraphs, truncated } = extractExcerpt(
      fixture("readme-magnitude.md"),
    );
    expect(paragraphs[0]).toMatch(
      /^Magnitude is an open source inference engine/,
    );
    expect(paragraphs.join("\n")).not.toMatch(/<|img\.shields|Get started/);
    expect(paragraphs).toContain("Download the installer:");
    expect(truncated).toBe(true);
    expect(total(paragraphs)).toBe(401);
  });

  it("TC-04: 合計 600 文字なら 400 文字で切って「…」を付ける", () => {
    const md = `${"a".repeat(300)}\n\n${"b".repeat(300)}`;
    const { paragraphs, truncated } = extractExcerpt(md);
    expect(paragraphs).toEqual(["a".repeat(300), `${"b".repeat(100)}…`]);
    expect(truncated).toBe(true);
  });

  it("TC-04: ちょうど 400 文字なら切らない", () => {
    expect(extractExcerpt("x".repeat(400))).toEqual({
      paragraphs: ["x".repeat(400)],
      truncated: false,
    });
  });

  it("TC-05: 段落の中の HTML は除き、script の中身も残さず、タグの中の文字は残す", () => {
    const { paragraphs } = extractExcerpt(
      "Hello <script>alert(1)</script> and <b>強調</b> text.",
    );
    expect(paragraphs).toEqual(["Hello and 強調 text."]);
  });

  it("TC-06: 見出しと画像だけの README は空の配列", () => {
    expect(
      extractExcerpt(
        "# Only\n\n![img](a.png)\n\n## Heading\n\n<p align='center'>logo</p>",
      ),
    ).toEqual({
      paragraphs: [],
      truncated: false,
    });
  });

  it("コードブロック・表・水平線を除き、リストの項目は段落として取る", () => {
    const md = [
      "```sh",
      "npm i",
      "```",
      "",
      "| a | b |",
      "|---|---|",
      "| 1 | 2 |",
      "",
      "---",
      "",
      "- one",
      "- **two**",
    ].join("\n");
    expect(extractExcerpt(md).paragraphs).toEqual(["one", "two"]);
  });

  it("文字参照は文字に戻し、GitHub の注記の印（[!NOTE] など）は除く", () => {
    const md =
      "Tom &amp; Jerry &lt;3 &#x2B50; &#26143;\n\n> [!NOTE]\n> **Updating?** Read this.";
    expect(extractExcerpt(md).paragraphs).toEqual([
      "Tom & Jerry <3 ⭐ 星",
      "Updating? Read this.",
    ]);
  });

  it("段落は 20 個まで（04 T-02）", () => {
    const md = Array.from({ length: 30 }, (_, i) => `p${i}`).join("\n\n");
    const { paragraphs, truncated } = extractExcerpt(md);
    expect(paragraphs).toHaveLength(20);
    expect(paragraphs[19]).toBe("p19…");
    expect(truncated).toBe(true);
  });
});

describe("上限の待ち分（TC-08、R-05-4）", () => {
  const now = new Date("2026-12-10T10:00:00Z");
  it("24 分 1 秒後なら 25 分（切り上げ）", () => {
    expect(
      retryAfterMinutes(String(Date.parse("2026-12-10T10:24:01Z") / 1000), now),
    ).toBe(25);
  });
  it("過ぎていれば最小の 1 分", () => {
    expect(
      retryAfterMinutes(String(Date.parse("2026-12-10T09:59:00Z") / 1000), now),
    ).toBe(1);
  });
});
