// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startViewer, type Viewer } from "../../src/client/viewer.ts";
import {
  $,
  apiError,
  deferred,
  json,
  mountPage,
  press,
  repos,
  settle,
  stubFetch,
  visible,
} from "./helpers.ts";

const NOW = new Date(2026, 11, 10, 12, 0, 0);
const at = (day: number, h: number, m: number) =>
  new Date(2026, 11, day, h, m).toISOString();
const SAVED = { fetchedAt: at(8, 9, 41), repos: repos(12) };
const FRESH = {
  fetchedAt: at(10, 11, 58),
  repos: repos(5).map((r) => ({ ...r, owner: `new-${r.owner}` })),
};

let viewer: Viewer | undefined;
beforeEach(() => mountPage());
afterEach(() => {
  viewer?.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openAtFifth() {
  viewer = startViewer({ now: () => NOW });
  await settle();
  for (let i = 0; i < 4; i++) press("ArrowRight");
  await settle();
}

const postCount = (calls: string[]) =>
  calls.filter((c) => c === "POST /api/trending/refresh").length;

describe("更新ボタンと R（TC-47）", () => {
  it("クリックで「正在更新…」になり、更新中の R・クリックは要求を増やさず、成功で新しい一覧の 1 件目へ", async () => {
    const refresh = deferred();
    const api = stubFetch({
      "GET /api/trending": () => json(200, SAVED),
      "POST /api/trending/refresh": () => refresh.promise,
    });
    await openAtFifth();
    expect($("position").textContent).toBe("第 5 / 12 个");

    $("refresh").click();
    await settle();
    expect($("refresh-label").textContent).toBe("正在更新…");
    expect($("refresh-kbd").hidden).toBe(true);
    expect($("refresh").getAttribute("aria-busy")).toBe("true");
    expect(visible("repo-card")).toBe(true);

    press("r");
    press("R");
    $("refresh").click();
    await settle();
    expect(postCount(api.calls)).toBe(1);

    refresh.resolve(json(200, FRESH));
    await settle();
    expect($("position").textContent).toBe("第 1 / 5 个");
    expect($("repo-owner").textContent).toBe("new-magnitudedev /");
    expect($("fetched-at").textContent).toBe("11:58");
    expect($("refresh-label").textContent).toBe("更新");
    expect($("refresh-kbd").hidden).toBe(false);
    expect($("refresh").getAttribute("aria-busy")).toBe("false");
  });

  it("R キーでも同じく更新が始まる", async () => {
    const api = stubFetch({
      "GET /api/trending": () => json(200, SAVED),
      "POST /api/trending/refresh": () => json(200, FRESH),
    });
    await openAtFifth();
    press("r");
    await settle();
    expect(postCount(api.calls)).toBe(1);
    expect($("position").textContent).toBe("第 1 / 5 个");
  });

  it.each([{ ctrlKey: true }, { altKey: true }, { metaKey: true }])(
    "修飾キー付きの R（%o）は更新せず、既定の動きを止めない（TC-34）",
    async (mods) => {
      const api = stubFetch({ "GET /api/trending": () => json(200, SAVED) });
      await openAtFifth();
      const event = press("r", mods);
      await settle();
      expect(postCount(api.calls)).toBe(0);
      expect(event.defaultPrevented).toBe(false);
    },
  );

  it("失敗の画面でも R で取り直す（TC-38）", async () => {
    let fail = true;
    const api = stubFetch({
      "GET /api/trending": () => apiError(404, "E-NO-DATA"),
      "POST /api/trending/refresh": () =>
        fail ? apiError(502, "E-UPSTREAM-UNREACHABLE") : json(200, FRESH),
    });
    viewer = startViewer({ now: () => NOW });
    await settle();
    press("r");
    await settle();
    expect(visible("state-error")).toBe(true);
    fail = false;
    press("R");
    await settle();
    expect(visible("repo-card")).toBe(true);
    expect(postCount(api.calls)).toBe(2);
  });
});

describe("保存した一覧がある状態での更新の失敗（TC-48）", () => {
  it.each([
    [
      () => apiError(502, "E-UPSTREAM-UNREACHABLE"),
      "更新失败：连不上 GitHub（网络不通或超时）",
    ],
    [
      () => Promise.reject(new TypeError("Failed to fetch")),
      "更新失败：连不上本地服务（请确认 npm start 还在运行）",
    ],
  ] as const)(
    "表示はそのままで、E-18 に知らせを 4 秒出す（%#）",
    async (response, message) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      stubFetch({
        "GET /api/trending": () => json(200, SAVED),
        "POST /api/trending/refresh": response,
      });
      await openAtFifth();

      $("refresh").click();
      await settle();

      expect($("position").textContent).toBe("第 5 / 12 个");
      expect($("fetched-at").textContent).toBe("12月8日 09:41");
      expect($("refresh-label").textContent).toBe("更新");
      expect($("toast").textContent).toBe(message);
      expect($("toast").classList.contains("is-visible")).toBe(true);
      await vi.advanceTimersByTimeAsync(3_999);
      expect($("toast").classList.contains("is-visible")).toBe(true);
      await vi.advanceTimersByTimeAsync(1);
      expect($("toast").classList.contains("is-visible")).toBe(false);
    },
  );
});
