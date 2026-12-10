import { build } from "esbuild";
import { describe, expect, it } from "vitest";

// TC-24 の束ねた JS の部分（R-07-12、N-03）。package.json の build と同じ設定で、書き出さずに束ねる
describe("束ねた画面の JS に認証情報が入らない（TC-24）", () => {
  it("ANTHROPIC_API_KEY に目印を入れて束ねても、目印も環境変数の名前も入らない", async () => {
    const MARKER = "sk-ant-TEST-MARKER";
    const before = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = MARKER;
    try {
      const result = await build({
        entryPoints: ["src/client/main.ts"],
        bundle: true,
        format: "esm",
        platform: "browser",
        write: false,
        outfile: "dist/client/app.js",
      });
      const js = result.outputFiles.map((f) => f.text).join("\n");
      expect(js.length).toBeGreaterThan(1000);
      expect(js).not.toContain(MARKER);
      expect(js).not.toContain("ANTHROPIC");
    } finally {
      if (before === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = before;
    }
  });
});
