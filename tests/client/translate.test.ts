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
const LIST = {
  fetchedAt: new Date(2026, 11, 10, 9, 41).toISOString(),
  repos: repos(5),
};
const path = (i: number) =>
  i === 1 ? "magnitudedev/magnitude" : `owner${i}/repo${i}`;
const README = (i: number) => `GET /api/readme/${path(i)}`;
const TRANS = (i: number) => `GET /api/translation/${path(i)}`;
const readmeOk = () =>
  json(200, { paragraphs: ["English paragraph."], truncated: false });
const zh = (i: number) => () =>
  json(200, {
    description: `中文简介${i}`,
    paragraphs: [`中文段落${i}`],
    translated: true,
  });

const TAG = {
  ok: "中文翻译 · 按 T 看原文",
  original: "原文 · 按 T 看中文",
  loading: "正在翻译…",
  failed: "翻译失败，显示原文 · 按 T 重试",
};

let viewer: Viewer | undefined;
beforeEach(() => mountPage());
afterEach(() => {
  viewer?.dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Routes = Parameters<typeof stubFetch>[0];
const routesFor = (n: number): Routes =>
  Object.fromEntries(
    Array.from({ length: n }, (_, k) => k + 1).flatMap((i) => [
      [README(i), readmeOk],
      [TRANS(i), zh(i)],
    ]),
  );
async function open(routes: Routes = {}) {
  const api = stubFetch({
    "GET /api/trending": () => json(200, LIST),
    ...routesFor(5),
    ...routes,
  });
  viewer = startViewer({ now: () => NOW });
  await settle();
  return api;
}
const count = (calls: string[], key: string) =>
  calls.filter((c) => c === key).length;
const desc = () => $("repo-desc").textContent;
const readme = () => $("readme-body").textContent;
const tag = () => $("translate-tag").textContent;

describe("訳文の表示（TC-43）", () => {
  it("応答前は「正在翻译…」で原文、応答後は E-09・E-12 が訳文", async () => {
    const pending = deferred();
    await open({ [TRANS(1)]: () => pending.promise });
    expect(tag()).toBe(TAG.loading);
    expect(desc()).toBe("Open source inference engine");
    expect(readme()).toBe("English paragraph.");
    pending.resolve(zh(1)());
    await settle();
    expect(desc()).toBe("中文简介1");
    expect(readme()).toBe("中文段落1");
    expect(tag()).toBe(TAG.ok);
    expect($("translate-tag").querySelector(".kbd")?.textContent).toBe("T");
  });

  it("README の取得待ちの間も「正在翻译…」で、訳文の要求はまだしない", async () => {
    const pending = deferred();
    const api = await open({ [README(1)]: () => pending.promise });
    expect(tag()).toBe(TAG.loading);
    expect(count(api.calls, TRANS(1))).toBe(0);
    pending.resolve(readmeOk());
    await settle();
    expect(count(api.calls, TRANS(1))).toBe(1);
    expect(tag()).toBe(TAG.ok);
  });

  it("README が無い件でも説明の訳を要求する", async () => {
    const api = await open({
      [README(1)]: () => apiError(404, "E-README-NOT-FOUND"),
    });
    expect(count(api.calls, TRANS(1))).toBe(1);
    expect(desc()).toBe("中文简介1");
    expect(readme()).toBe("这个仓库没有项目说明（README）");
  });

  it("訳す必要が無かった件（translated: false）も「中文翻译」の札", async () => {
    await open({
      [TRANS(1)]: () =>
        json(200, {
          description: "原本就是中文",
          paragraphs: ["中文"],
          translated: false,
        }),
    });
    expect(tag()).toBe(TAG.ok);
    expect(desc()).toBe("原本就是中文");
  });
});

describe("T で原文 ⇔ 訳文（TC-44）", () => {
  it("T で原文、送っても原文のまま、T で訳文。開き直すと訳文", async () => {
    await open();
    press("t");
    expect(desc()).toBe("Open source inference engine");
    expect(readme()).toBe("English paragraph.");
    expect(tag()).toBe(TAG.original);
    press("ArrowRight");
    await settle();
    expect(desc()).toBe("Open source inference engine");
    expect(tag()).toBe(TAG.original);
    press("T");
    expect(desc()).toBe("中文简介2");
    expect(tag()).toBe(TAG.ok);
    press("t");
    viewer?.dispose();
    mountPage();
    viewer = startViewer({ now: () => NOW });
    await settle();
    expect(desc()).toBe("中文简介1");
    expect(tag()).toBe(TAG.ok);
  });

  it("翻訳中に T を押すと原文表示になる", async () => {
    await open({ [TRANS(1)]: () => deferred().promise });
    press("t");
    expect(tag()).toBe(TAG.original);
  });

  it("更新に成功しても原文表示は保つ（R-08-4）", async () => {
    await open({ "POST /api/trending/refresh": () => json(200, LIST) });
    press("t");
    press("r");
    await settle();
    expect(tag()).toBe(TAG.original);
    expect(desc()).toBe("Open source inference engine");
  });
});

describe("翻訳の失敗（TC-45）", () => {
  it("原文と失敗の札。T で訳し直し、札は「正在翻译…」", async () => {
    const retry = deferred();
    let first = true;
    const api = await open({
      [TRANS(1)]: () => {
        if (first) {
          first = false;
          return apiError(502, "E-TRANSLATE-FAILED");
        }
        return retry.promise;
      },
    });
    expect(desc()).toBe("Open source inference engine");
    expect(readme()).toBe("English paragraph.");
    expect(tag()).toBe(TAG.failed);
    press("t");
    expect(tag()).toBe(TAG.loading);
    expect(count(api.calls, TRANS(1))).toBe(2);
    retry.resolve(zh(1)());
    await settle();
    expect(desc()).toBe("中文简介1");
  });

  it("届かないときも失敗の札", async () => {
    await open({
      [TRANS(1)]: () => Promise.reject(new TypeError("Failed to fetch")),
    });
    expect(tag()).toBe(TAG.failed);
  });

  it("原文表示中に失敗した件は「原文」の札で、T で解くと失敗の札", async () => {
    await open({ [TRANS(2)]: () => apiError(502, "E-TRANSLATE-FAILED") });
    press("t");
    press("ArrowRight");
    await settle();
    expect(tag()).toBe(TAG.original);
    press("t");
    expect(tag()).toBe(TAG.failed);
  });

  it("失敗した件は、次に表示したときにも要求し直す（05 §6）", async () => {
    const api = await open({
      [TRANS(1)]: () => apiError(502, "E-TRANSLATE-FAILED"),
    });
    press("ArrowRight");
    await settle();
    press("ArrowLeft");
    await settle();
    expect(count(api.calls, TRANS(1))).toBe(2);
  });
});

describe("要求の順と使い回し（TC-41・TC-42 の訳の部分）", () => {
  it("TC-41: 2 件目を出すと 3 件目の README の応答の後に 3 件目の訳を呼ぶ", async () => {
    const api = await open();
    press("ArrowRight");
    await settle();
    const r3 = api.calls.indexOf(README(3));
    const t3 = api.calls.indexOf(TRANS(3));
    expect(r3).toBeGreaterThanOrEqual(0);
    expect(t3).toBeGreaterThan(r3);
    expect(count(api.calls, TRANS(4))).toBe(0);
  });

  it("TC-42: → → ← ← で戻っても 1 件目の訳は 1 回しか呼ばない", async () => {
    const api = await open();
    for (const key of ["ArrowRight", "ArrowRight", "ArrowLeft", "ArrowLeft"]) {
      press(key);
      await settle();
    }
    expect(count(api.calls, TRANS(1))).toBe(1);
    expect(desc()).toBe("中文简介1");
  });

  it("更新に成功したら訳の使い回しも捨てる", async () => {
    const api = await open({
      "POST /api/trending/refresh": () => json(200, LIST),
    });
    press("r");
    await settle();
    expect(count(api.calls, TRANS(1))).toBe(2);
  });

  it("別の件の訳の応答は表示中の件を書き換えない", async () => {
    await open();
    expect(desc()).toBe("中文简介1");
    expect(readme()).toBe("中文段落1");
  });
});

it("TC-40: 3 件目で API-02・API-03 が 502 でも →・←・Enter は動く", async () => {
  const opened = vi.spyOn(window, "open").mockReturnValue(null);
  await open({
    [README(3)]: () => apiError(502, "E-README-FAILED"),
    [TRANS(3)]: () => apiError(502, "E-TRANSLATE-FAILED"),
  });
  press("ArrowRight");
  press("ArrowRight");
  await settle();
  expect(tag()).toBe(TAG.failed);
  press("ArrowRight");
  expect($("position").textContent).toBe("第 4 / 5 个");
  press("ArrowLeft");
  press("Enter");
  expect(opened).toHaveBeenCalledWith(
    "https://github.com/owner3/repo3",
    "_blank",
    "noopener",
  );
});

it("TC-46（訳の部分）: HTML を含む訳文も文字のまま出す", async () => {
  const evil = "<img src=x onerror=alert(1)>";
  await open({
    [TRANS(1)]: () =>
      json(200, { description: evil, paragraphs: [evil], translated: true }),
  });
  expect(document.querySelector(".repo-card img")).toBeNull();
  expect(desc()).toBe(evil);
  expect(readme()).toBe(evil);
});

describe("T を無視する場面（TC-34・TC-35 の T の部分）", () => {
  it.each([{ ctrlKey: true }, { metaKey: true }, { altKey: true }])(
    "%o + T は何もせず既定の動きも止めない",
    async (mods) => {
      await open();
      const event = press("t", mods);
      expect(tag()).toBe(TAG.ok);
      expect(event.defaultPrevented).toBe(false);
    },
  );

  it.each<[string, Routes]>([
    ["空", { "GET /api/trending": () => apiError(404, "E-NO-DATA") }],
    ["失敗", { "GET /api/trending": () => apiError(500, "E-INTERNAL") }],
  ])("%s の画面で T は何もしない", async (_, routes) => {
    await open(routes);
    const before = document.body.innerHTML;
    press("t");
    expect(document.body.innerHTML).toBe(before);
  });

  it("読込中の画面で T は何もしない", async () => {
    await open({
      "GET /api/trending": () => apiError(404, "E-NO-DATA"),
      "POST /api/trending/refresh": () => deferred().promise,
    });
    $("fetch-first").click();
    await settle();
    expect(visible("state-loading")).toBe(true);
    const before = document.body.innerHTML;
    press("t");
    expect(document.body.innerHTML).toBe(before);
  });
});
