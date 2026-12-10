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
const LIST = {
  fetchedAt: new Date(2026, 11, 10, 9, 41).toISOString(),
  repos: repos(5),
};
const README_1 = "GET /api/readme/magnitudedev/magnitude";
const readmeOf = (i: number) =>
  i === 1 ? README_1 : `GET /api/readme/owner${i}/repo${i}`;
const paragraphs =
  (...p: string[]) =>
  () =>
    json(200, { paragraphs: p, truncated: false });

let viewer: Viewer | undefined;
beforeEach(() => mountPage());
afterEach(() => {
  viewer?.dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Routes = Parameters<typeof stubFetch>[0];
async function open(routes: Routes = {}) {
  const api = stubFetch({
    "GET /api/trending": () => json(200, LIST),
    ...routes,
  });
  viewer = startViewer({ now: () => NOW });
  await settle();
  return api;
}
const count = (calls: string[], key: string) =>
  calls.filter((c) => c === key).length;
const body = () => $("readme-body");

describe("E-12 の状態（TC-39）", () => {
  it("応答待ちの間は「正在读取项目说明…」", async () => {
    const pending = deferred();
    await open({ [README_1]: () => pending.promise });
    expect(body().textContent).toBe("正在读取项目说明…");
    expect(body().classList.contains("is-loading")).toBe(true);
    pending.resolve(json(200, { paragraphs: ["Hello."], truncated: false }));
    await settle();
    expect(body().classList.contains("is-loading")).toBe(false);
  });

  it("段落は 1 つずつ p 要素で出す", async () => {
    await open({ [README_1]: paragraphs("First.", "Second…") });
    expect([...body().querySelectorAll("p")].map((p) => p.textContent)).toEqual(
      ["First.", "Second…"],
    );
    expect(body().classList.contains("is-status")).toBe(false);
  });

  it.each([
    [
      "404",
      () => apiError(404, "E-README-NOT-FOUND"),
      "这个仓库没有项目说明（README）",
    ],
    ["段落が空", paragraphs(), "这个仓库没有项目说明（README）"],
    [
      "上限",
      () => apiError(503, "E-GITHUB-RATE-LIMITED", { retryAfterMinutes: 25 }),
      "项目说明暂时取不到：GitHub 访问次数已达上限，约 25 分钟后恢复",
    ],
    ["502", () => apiError(502, "E-README-FAILED"), "项目说明读取失败"],
    ["400", () => apiError(400, "E-VALIDATION"), "项目说明读取失败"],
    [
      "届かない",
      () => Promise.reject(new TypeError("Failed to fetch")),
      "项目说明读取失败",
    ],
  ] as [string, () => Response | Promise<Response>, string][])(
    "%s → %s",
    async (_, response, text) => {
      await open({ [README_1]: response });
      expect(body().textContent).toBe(text);
      expect(body().classList.contains("is-status")).toBe(true);
      expect(body().querySelector("p")).toBeNull();
    },
  );
});

describe("README の取得と使い回し", () => {
  it("TC-41: カードを出すと表示中と次の 1 件の README を呼ぶ", async () => {
    const api = await open();
    expect(count(api.calls, readmeOf(1))).toBe(1);
    expect(count(api.calls, readmeOf(2))).toBe(1);
    expect(count(api.calls, readmeOf(3))).toBe(0);
    press("ArrowRight");
    await settle();
    expect(count(api.calls, readmeOf(3))).toBe(1);
  });

  it("TC-42: → → ← ← で戻っても 1 件目の README は 1 回しか呼ばない", async () => {
    const api = await open({ [README_1]: paragraphs("Hello.") });
    for (const key of ["ArrowRight", "ArrowRight", "ArrowLeft", "ArrowLeft"]) {
      press(key);
      await settle();
    }
    expect(count(api.calls, README_1)).toBe(1);
    expect(body().textContent).toBe("Hello.");
  });

  it("先に取った次の件は、送るとすぐ出る", async () => {
    await open({ [readmeOf(2)]: paragraphs("Second repo.") });
    press("ArrowRight");
    expect(body().textContent).toBe("Second repo.");
  });

  it("失敗した件は、次に表示したときに取り直す（05 §6）", async () => {
    let fail = true;
    const api = await open({
      [README_1]: () =>
        fail
          ? apiError(502, "E-README-FAILED")
          : json(200, { paragraphs: ["Now ok."], truncated: false }),
    });
    expect(body().textContent).toBe("项目说明读取失败");
    fail = false;
    press("ArrowRight");
    await settle();
    press("ArrowLeft");
    await settle();
    expect(count(api.calls, README_1)).toBe(2);
    expect(body().textContent).toBe("Now ok.");
  });

  it("別の件の応答は、表示中の件の E-12 を書き換えない", async () => {
    const second = deferred();
    await open({
      [README_1]: paragraphs("First."),
      [readmeOf(2)]: () => second.promise,
    });
    second.resolve(json(200, { paragraphs: ["Second."], truncated: false }));
    await settle();
    expect(body().textContent).toBe("First.");
  });

  it("更新に成功したら使い回しを捨てて取り直す（05 §6）", async () => {
    const api = await open({
      [README_1]: paragraphs("Hello."),
      "POST /api/trending/refresh": () => json(200, LIST),
    });
    press("r");
    await settle();
    expect(count(api.calls, README_1)).toBe(2);
  });
});

describe("README の失敗は他の操作を妨げない（TC-40 の README の部分）", () => {
  it("3 件目の API-02 が 502 でも →・←・Enter は動く", async () => {
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    await open({ [readmeOf(3)]: () => apiError(502, "E-README-FAILED") });
    press("ArrowRight");
    press("ArrowRight");
    await settle();
    expect(body().textContent).toBe("项目说明读取失败");
    press("ArrowRight");
    expect($("position").textContent).toBe("第 4 / 5 个");
    press("ArrowLeft");
    expect($("position").textContent).toBe("第 3 / 5 个");
    press("Enter");
    expect(opened).toHaveBeenCalledWith(
      "https://github.com/owner3/repo3",
      "_blank",
      "noopener",
    );
  });
});

it("TC-46（README の部分）: HTML を含む文字は文字のまま出し、img 要素を作らない", async () => {
  await open({ [README_1]: paragraphs("<img src=x onerror=alert(1)>") });
  expect(body().querySelector("img")).toBeNull();
  expect(body().textContent).toBe("<img src=x onerror=alert(1)>");
});
