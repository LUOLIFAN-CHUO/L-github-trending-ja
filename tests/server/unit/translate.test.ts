import { describe, expect, it } from "vitest";
import {
  createClaudeClient,
  finishTranslation,
  isChinese,
  sourceHash,
} from "../../../src/server/translate.ts";

describe("中国語かの判定（TC-07、R-07-2）", () => {
  it.each([
    ["一个开源的浏览器智能体", true],
    ["Open-source browser agent", false],
    ["オープンソースのブラウザ", false],
    ["用 Rust 写的命令行工具", true],
    ["Rust 写的 CLI 工具 for 开发者", false],
    ["五个汉字啊 abcde", true],
    ["四个汉字 abcde", false],
    ["中文说明，但是有一个かな", false],
  ])("%s → %s", (text, expected) => {
    expect(isChinese(text)).toBe(expected);
  });
});

describe("訳の仕上げ（TC-09、R-07-8）", () => {
  it("truncated で最後の段落が「…」で終わらなければ 1 つ足す", () => {
    expect(finishTranslation(["一", "二"], true)).toEqual(["一", "二…"]);
  });
  it("もう「…」で終わっていればそのまま（「……」にしない）", () => {
    expect(finishTranslation(["一", "二…"], true)).toEqual(["一", "二…"]);
  });
  it("truncated でなければ足さない。空の配列もそのまま", () => {
    expect(finishTranslation(["一"], false)).toEqual(["一"]);
    expect(finishTranslation([], true)).toEqual([]);
  });
});

describe("原文の指紋（API-03 Process 4）", () => {
  it("同じ原文なら同じ 64 桁の 16 進、違えば違う", () => {
    const a = sourceHash({ description: "x", paragraphs: ["p"] });
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(sourceHash({ description: "x", paragraphs: ["p"] })).toBe(a);
    expect(sourceHash({ description: "x", paragraphs: ["q"] })).not.toBe(a);
    expect(sourceHash({ description: null, paragraphs: ["x", "p"] })).not.toBe(
      sourceHash({ description: "x", paragraphs: ["p"] }),
    );
  });
});

it("TC-23 1): SDK のクライアントは timeout 30000・maxRetries 1（05 §5）", () => {
  const client = createClaudeClient({ apiKey: "test-only-not-a-key" });
  expect(client.timeout).toBe(30_000);
  expect(client.maxRetries).toBe(1);
});
