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
  repo,
  repos,
  settle,
  stubFetch,
  visible,
} from "./helpers.ts";

// 画面の「今」: 2026-12-10 12:00（PC の時刻）
const NOW = new Date(2026, 11, 10, 12, 0, 0);
const at = (day: number, h: number, m: number) =>
  new Date(2026, 11, day, h, m).toISOString();

const listCalls = (calls: string[]) =>
  calls.filter((c) => !/^GET \/api\/(readme|translation)\//.test(c));

let viewer: Viewer | undefined;
beforeEach(() => mountPage());
afterEach(() => {
  viewer?.dispose();
  vi.unstubAllGlobals();
});

async function open() {
  viewer = startViewer({ now: () => NOW });
  await settle();
}

describe("開いたとき: 保存した一覧がある（TC-30）", () => {
  it("1 件目のカードと位置と今日の取得時刻を出し、API-04 は呼ばない", async () => {
    const api = stubFetch({
      "GET /api/trending": () =>
        json(200, { fetchedAt: at(10, 9, 41), repos: repos(12) }),
    });
    await open();

    expect(visible("repo-card")).toBe(true);
    expect(document.querySelectorAll(".repo-card:not(.ghost)")).toHaveLength(1);
    expect($("repo-owner").textContent).toBe("magnitudedev /");
    expect($("repo-name").textContent).toBe("magnitude");
    expect($("repo-desc").textContent).toBe("Open source inference engine");
    expect($("repo-lang").textContent).toBe("Rust");
    expect($("today-stars").textContent).toBe("+1,598");
    expect($("repo-stars").textContent).toBe("14,808");
    expect($("position").textContent).toBe("第 1 / 12 个");
    expect($("fetched-at").textContent).toBe("09:41");
    // 一覧について呼ぶのは API-01 だけ（README の API-02・訳の API-03 は除いて数える）
    expect(listCalls(api.calls)).toEqual(["GET /api/trending"]);
  });

  it("前日以前に取得した一覧は「M月D日 HH:MM」で出す", async () => {
    stubFetch({
      "GET /api/trending": () =>
        json(200, { fetchedAt: at(8, 9, 41), repos: repos(12) }),
    });
    await open();
    expect(document.querySelector('[data-id="S-01.E-02"]')?.textContent).toBe(
      "全部语言 · 更新于 12月8日 09:41",
    );
  });
});

describe("カードの中身（TC-31）", () => {
  it("説明の無い件は「（没有简介）」、言語の無い件は言語の札を出さない", async () => {
    stubFetch({
      "GET /api/trending": () =>
        json(200, {
          fetchedAt: at(10, 9, 41),
          repos: [repo({ description: null, language: null })],
        }),
    });
    await open();
    expect($("repo-desc").textContent).toBe("（没有简介）");
    expect($("chip-lang").hidden).toBe(true);
  });

  it("外から来た文字はタグとして解釈しない", async () => {
    stubFetch({
      "GET /api/trending": () =>
        json(200, {
          fetchedAt: at(10, 9, 41),
          repos: [repo({ description: "<img src=x onerror=alert(1)>" })],
        }),
    });
    await open();
    expect($("repo-desc").querySelector("img")).toBeNull();
    expect($("repo-desc").textContent).toBe("<img src=x onerror=alert(1)>");
  });
});

describe("保存した一覧が無い（TC-49）", () => {
  it("「还没有获取过热榜」と「获取」を出し、押すと読込中を経て 1 件目になる", async () => {
    const refresh = deferred();
    const api = stubFetch({
      "GET /api/trending": () => apiError(404, "E-NO-DATA"),
      "POST /api/trending/refresh": () => refresh.promise,
    });
    await open();

    expect(visible("state-empty")).toBe(true);
    expect($("state-empty").textContent).toContain("还没有获取过热榜");
    expect($("state-empty").textContent).toContain(
      "按回车或 R 获取今天的热榜。获取后会保存下来，关掉再打开也能看。",
    );
    expect($("fetch-first").textContent).toContain("获取");
    expect(document.querySelector('[data-id="S-01.E-02"]')?.textContent).toBe(
      "全部语言 · 更新于 --:--",
    );
    expect(visible("repo-card")).toBe(false);

    $("fetch-first").click();
    await settle();
    expect(visible("state-loading")).toBe(true);
    expect($("state-loading").textContent).toContain("正在获取今天的热榜…");
    expect($("refresh-label").textContent).toBe("正在更新…");

    refresh.resolve(json(200, { fetchedAt: at(10, 11, 30), repos: repos(3) }));
    await settle();
    expect(visible("repo-card")).toBe(true);
    expect($("position").textContent).toBe("第 1 / 3 个");
    expect($("fetched-at").textContent).toBe("11:30");
    expect(listCalls(api.calls)).toEqual([
      "GET /api/trending",
      "POST /api/trending/refresh",
    ]);
  });

  it("Enter でも取得が始まる", async () => {
    const api = stubFetch({
      "GET /api/trending": () => apiError(404, "E-NO-DATA"),
      "POST /api/trending/refresh": () =>
        json(200, { fetchedAt: at(10, 11, 30), repos: repos(3) }),
    });
    await open();
    press("Enter");
    await settle();
    expect(api.calls).toContain("POST /api/trending/refresh");
    expect(visible("repo-card")).toBe(true);
  });
});

describe("取得の失敗（TC-37）", () => {
  const cases: [string, () => Response | Promise<Response>, string][] = [
    [
      "E-UPSTREAM-UNREACHABLE",
      () => apiError(502, "E-UPSTREAM-UNREACHABLE"),
      "连不上 GitHub（网络不通或超时）",
    ],
    [
      "E-UPSTREAM-PARSE",
      () => apiError(502, "E-UPSTREAM-PARSE"),
      "GitHub 热榜页面的结构可能变了，暂时读不出仓库",
    ],
    [
      "E-UPSTREAM-STATUS",
      () => apiError(502, "E-UPSTREAM-STATUS", { status: 503 }),
      "GitHub 返回了错误（503）",
    ],
    [
      "fetch 自体の失敗",
      () => Promise.reject(new TypeError("Failed to fetch")),
      "连不上本地服务（请确认 npm start 还在运行）",
    ],
    [
      "E-INTERNAL",
      () => apiError(500, "E-INTERNAL"),
      "连不上本地服务（请确认 npm start 还在运行）",
    ],
  ];

  it.each(cases)(
    "「获取」の後の %s は失敗の札と原因を出す",
    async (_, response, reason) => {
      stubFetch({
        "GET /api/trending": () => apiError(404, "E-NO-DATA"),
        "POST /api/trending/refresh": response,
      });
      await open();
      $("fetch-first").click();
      await settle();

      expect(visible("state-error")).toBe(true);
      expect($("state-error").textContent).toContain("没能获取今天的热榜");
      expect($("error-reason").textContent).toBe(reason);
      expect($("retry").textContent).toContain("重试");
    },
  );

  it("開いたときに API-01 自体が届かなければ「连不上本地服务」", async () => {
    stubFetch({
      "GET /api/trending": () =>
        Promise.reject(new TypeError("Failed to fetch")),
    });
    await open();
    expect(visible("state-error")).toBe(true);
    expect($("error-reason").textContent).toBe(
      "连不上本地服务（请确认 npm start 还在运行）",
    );
  });
});

describe("再試行（TC-38）", () => {
  it.each([
    ["「重试」のクリック", () => $("retry").click()],
    ["Enter", () => void press("Enter")],
  ])("%s で読込中になり、成功すれば 1 件目が出る", async (_, act) => {
    let fail = true;
    const refresh = deferred();
    const api = stubFetch({
      "GET /api/trending": () => apiError(404, "E-NO-DATA"),
      "POST /api/trending/refresh": () =>
        fail ? apiError(502, "E-UPSTREAM-UNREACHABLE") : refresh.promise,
    });
    await open();
    $("fetch-first").click();
    await settle();
    expect(visible("state-error")).toBe(true);

    fail = false;
    act();
    await settle();
    expect(visible("state-loading")).toBe(true);
    refresh.resolve(json(200, { fetchedAt: at(10, 11, 30), repos: repos(2) }));
    await settle();
    expect(visible("repo-card")).toBe(true);
    expect($("position").textContent).toBe("第 1 / 2 个");
    expect(
      api.calls.filter((c) => c === "POST /api/trending/refresh"),
    ).toHaveLength(2);
  });
});
