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
} from "./helpers.ts";

const NOW = new Date(2026, 11, 10, 12, 0, 0);
const SAVED = {
  fetchedAt: new Date(2026, 11, 10, 9, 41).toISOString(),
  repos: repos(12),
};

let viewer: Viewer | undefined;
beforeEach(() => mountPage());
afterEach(() => {
  viewer?.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open(at = 0) {
  stubFetch({ "GET /api/trending": () => json(200, SAVED) });
  viewer = startViewer({ now: () => NOW });
  await settle();
  for (let i = 0; i < at; i++) press("ArrowRight");
}

describe("→ / ← で送る（TC-32）", () => {
  it("3 件目から → で 4 件目、← で 2 件目", async () => {
    await open(2);
    expect($("position").textContent).toBe("第 3 / 12 个");
    press("ArrowRight");
    expect($("position").textContent).toBe("第 4 / 12 个");
    expect($("repo-name").textContent).toBe("repo4");
    press("ArrowLeft");
    press("ArrowLeft");
    expect($("position").textContent).toBe("第 2 / 12 个");
  });

  it("送ると前のカードの写しが押した向きに出て、新しいカードは反対側から入る（R-03-5）", async () => {
    await open();
    press("ArrowRight");
    expect($("repo-card").classList.contains("slide-next")).toBe(true);
    const ghost = document.querySelector(".repo-card.ghost");
    expect(ghost?.classList.contains("out-left")).toBe(true);
    expect(ghost?.hasAttribute("id")).toBe(false);
    expect(ghost?.querySelector("[id],[data-id]")).toBeNull();
  });

  it("動きを減らす設定では写しを作らない（R-03-5）", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({ matches: query.includes("reduce"), media: query }) as MediaQueryList,
    );
    await open();
    press("ArrowRight");
    expect(document.querySelector(".repo-card.ghost")).toBeNull();
    expect($("position").textContent).toBe("第 2 / 12 个");
  });
});

describe("端（TC-33）", () => {
  it.each([
    ["ArrowRight", 11, "已经是最后一个了", "第 12 / 12 个", "bump-end"],
    ["ArrowLeft", 0, "已经是第一个了", "第 1 / 12 个", "bump-start"],
  ])(
    "%s を端で押すと移動せず、知らせを 2 秒出して揺らす",
    async (key, at, message, position, bump) => {
      await open(at);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      press(key);
      expect($("position").textContent).toBe(position);
      expect($("toast").textContent).toBe(message);
      expect($("toast").classList.contains("is-visible")).toBe(true);
      expect($("repo-card").classList.contains(bump)).toBe(true);
      await vi.advanceTimersByTimeAsync(1_999);
      expect($("toast").classList.contains("is-visible")).toBe(true);
      await vi.advanceTimersByTimeAsync(1);
      expect($("toast").classList.contains("is-visible")).toBe(false);
    },
  );
});

describe("修飾キー（TC-34）", () => {
  it.each([
    ["ArrowLeft", { altKey: true }],
    ["ArrowRight", { ctrlKey: true }],
    ["ArrowRight", { metaKey: true }],
    ["Enter", { shiftKey: true }],
    ["Enter", { ctrlKey: true }],
    ["Enter", { altKey: true }],
    ["Enter", { metaKey: true }],
  ])("%s + %o は何もせず、既定の動きを止めない", async (key, mods) => {
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    await open(2);
    const event = press(key, mods);
    expect($("position").textContent).toBe("第 3 / 12 个");
    expect(opened).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});

describe("一覧が出ていない状態（TC-35）", () => {
  const states: [string, () => Response | Promise<Response>][] = [
    ["空", () => apiError(404, "E-NO-DATA")],
    ["失敗", () => Promise.reject(new TypeError("Failed to fetch"))],
  ];
  it.each(states)("%s の状態では →・← は何もしない", async (_, first) => {
    stubFetch({ "GET /api/trending": first });
    viewer = startViewer({ now: () => NOW });
    await settle();
    const before = document.body.innerHTML;
    press("ArrowRight");
    press("ArrowLeft");
    expect(document.body.innerHTML).toBe(before);
  });

  it("読込中は →・← は何もしない", async () => {
    const refresh = deferred();
    stubFetch({
      "GET /api/trending": () => apiError(404, "E-NO-DATA"),
      "POST /api/trending/refresh": () => refresh.promise,
    });
    viewer = startViewer({ now: () => NOW });
    await settle();
    $("fetch-first").click();
    await settle();
    const before = document.body.innerHTML;
    press("ArrowRight");
    press("ArrowLeft");
    expect(document.body.innerHTML).toBe(before);
  });
});

describe("Enter で GitHub を開く（TC-36）", () => {
  it("表示中の件の GitHub ページを新しいタブで開き、表示は同じ件のまま", async () => {
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    await open();
    press("Enter");
    expect(opened).toHaveBeenCalledTimes(1);
    expect(opened).toHaveBeenCalledWith(
      "https://github.com/magnitudedev/magnitude",
      "_blank",
      "noopener",
    );
    expect($("position").textContent).toBe("第 1 / 12 个");
  });
});
