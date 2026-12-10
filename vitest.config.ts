import { defineConfig } from "vitest/config";

// 画面の結合テストはファイル先頭の `// @vitest-environment happy-dom` で切り替える（07 §2）
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
