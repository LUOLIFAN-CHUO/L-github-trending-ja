import { describe, expect, it } from "vitest";
import { readLimited } from "../../../src/server/body.ts";

const encoder = new TextEncoder();

/** text を chunk ごとに返し、forever なら終わらない本文 */
function streamed(text: string, forever = false): Response {
  let sent = false;
  return new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent && !forever) return controller.close();
        sent = true;
        controller.enqueue(encoder.encode(text));
      },
    }),
  );
}

describe("本文を上限まで読む（05 API-02 Process 3、API-04 Process 2）", () => {
  it("上限以下ならそのまま全部", async () => {
    expect(await readLimited(streamed("hello 世界"), 1024)).toBe("hello 世界");
  });

  it("終わらない本文でも上限のバイト数で読むのをやめる", async () => {
    const text = await readLimited(streamed("a".repeat(1000), true), 4096);
    expect(text).toBe("a".repeat(4096));
  });

  it("上限が文字の途中でも、壊れた文字を足さない", async () => {
    // 「界」は 3 バイト。5 バイト目で切ると「世」だけ残る
    expect(await readLimited(streamed("世界"), 5)).toBe("世");
  });

  it("本文が無ければ空の文字列", async () => {
    expect(await readLimited(new Response(null), 10)).toBe("");
  });
});
