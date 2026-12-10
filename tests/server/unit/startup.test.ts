import { describe, expect, it } from "vitest";
import { startupLines } from "../../../src/server/startup.ts";

const base = {
  name: "github-trending-viewer",
  version: "0.1.0",
  port: 8787,
  file: "/home/u/.local/share/github-trending-viewer/snapshot.json",
};

describe("起動の 1 行（06 §2・§6）", () => {
  it("版・URL・保存ファイルの場所・保存した一覧の取得時刻を 1 行に出す", () => {
    const lines = startupLines({
      ...base,
      fetchedAt: new Date(2026, 11, 10, 9, 41),
      env: { ANTHROPIC_API_KEY: "sk-ant-TEST-MARKER" },
    });
    expect(lines).toEqual([
      "github-trending-viewer 0.1.0 — http://localhost:8787 — 保存ファイル: /home/u/.local/share/github-trending-viewer/snapshot.json（保存した一覧: 2026-12-10 09:41 に取得）",
    ]);
    expect(lines.join("\n")).not.toContain("sk-ant-TEST-MARKER");
  });

  it("保存した一覧が無ければ「なし」、ANTHROPIC_API_KEY が無ければ警告を 1 行足す（06 §4）", () => {
    expect(startupLines({ ...base, fetchedAt: null, env: {} })).toEqual([
      "github-trending-viewer 0.1.0 — http://localhost:8787 — 保存ファイル: /home/u/.local/share/github-trending-viewer/snapshot.json（保存した一覧: なし）",
      "ANTHROPIC_API_KEY が設定されていないため、翻訳は失敗します",
    ]);
  });

  it("空の ANTHROPIC_API_KEY も無いものとして警告する", () => {
    expect(
      startupLines({
        ...base,
        fetchedAt: null,
        env: { ANTHROPIC_API_KEY: "" },
      }),
    ).toHaveLength(2);
  });
});
