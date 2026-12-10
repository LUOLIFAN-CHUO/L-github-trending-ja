// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mountViewer } from "../../src/public/viewer.ts";

const markup = readFileSync("src/public/index.html", "utf8");
const data = readFileSync("tests/fixtures/public-catalog.json", "utf8");

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function key(value: string, target: EventTarget = document.body) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key: value, bubbles: true }),
  );
}

beforeEach(() => {
  const body = document.createElement("body");
  document.body.replaceWith(body);
  body.innerHTML = markup.split("<body>")[1].split("</body>")[0];
  localStorage.clear();
});

describe("S-02 public viewer", () => {
  it("starts on the latest day, navigates in rank order and stops at the ends", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(new Response(data));
    await mountViewer(fetchFn, () => new Date("2026-12-10T08:00:00Z"));
    expect(element("repo-name").textContent).toBe("localsend");
    expect(element("count").textContent).toBe("1 / 2");
    expect(element("notice").hidden).toBe(true);
    expect(element<HTMLButtonElement>("previous").disabled).toBe(true);
    key("ArrowLeft");
    expect(element("repo-name").textContent).toBe("localsend");
    element("next").click();
    expect(element("repo-name").textContent).toBe("drawio");
    expect(element<HTMLButtonElement>("next").disabled).toBe(true);
    key("ArrowRight");
    expect(element("count").textContent).toBe("2 / 2");
    key("ArrowLeft");
    expect(element("count").textContent).toBe("1 / 2");
    const dates = element("dates").querySelectorAll("button");
    dates[1].click();
    expect(element("repo-name").textContent).toBe("voicevox");
    expect(element("count").textContent).toBe("1 / 1");
    expect(element("technology").parentElement?.hidden).toBe(true);
    dates[0].click();
    expect(element("repo-name").textContent).toBe("localsend");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("opens the repo with Enter unless another control has focus", async () => {
    await mountViewer(async () => new Response(data));
    const link = element<HTMLAnchorElement>("github");
    expect(link.href).toBe("https://github.com/localsend/localsend");
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener noreferrer");
    const click = vi.spyOn(link, "click").mockImplementation(() => {});
    key("Enter");
    key("Enter", element("next"));
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("distinguishes loading and initial 404, then retries errors via API-05 only", async () => {
    let finish!: (response: Response) => void;
    const initialRead = mountViewer(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    expect(element("S-02").getAttribute("aria-busy")).toBe("true");
    expect(element("card").hidden).toBe(true);
    finish(new Response(null, { status: 404 }));
    await initialRead;
    expect(element("status-title").textContent).toBe(
      "The first edition is on its way",
    );
    expect(element("dates").hidden).toBe(true);
    expect(element("retry").hidden).toBe(true);
  });
});

describe("API-05 retry", () => {
  it("recovers after a broken catalog and reports a previous edition", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("{ broken json"))
      .mockResolvedValueOnce(new Response(data));
    await mountViewer(fetchFn, () => new Date("2026-12-11T05:00:00Z"));
    expect(element("status-title").textContent).toBe(
      "We couldn’t load the ranking",
    );
    expect(element("position").hidden).toBe(true);
    element("retry").click();
    await vi.waitFor(() => expect(element("card").hidden).toBe(false));
    expect(element("notice").hidden).toBe(false);
    expect(fetchFn.mock.calls.map(([url]) => url)).toEqual([
      "/data/catalog.json",
      "/data/catalog.json",
    ]);
  });
});

describe("S-02 display languages", () => {
  it("changes copy and translations without moving to a different date or card", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(new Response(data));
    await mountViewer(fetchFn);
    element("next").click();
    document.querySelector<HTMLButtonElement>('[data-language="ja"]')!.click();
    expect(document.documentElement.lang).toBe("ja");
    expect(document.title).toBe("GitHub トレンド");
    expect(element("repo-name").textContent).toBe("drawio");
    expect(element("source-status").textContent).toContain("原文");
    expect(element("source-status").hidden).toBe(false);
    expect(element("original").hidden).toBe(true);
    element("previous").click();
    expect(element("description").textContent).toBe(
      "近くの端末とファイルを共有。",
    );
    key("T");
    expect(element("description").textContent).toBe(
      "Share files with nearby devices.",
    );
    expect(element("original").getAttribute("aria-pressed")).toBe("true");
    document
      .querySelector<HTMLButtonElement>('[data-language="zh-CN"]')!
      .click();
    expect(element("description").textContent).toBe("与附近的设备共享文件。");
    expect(element("count").textContent).toBe("第 1 / 2 个");
    expect(localStorage.getItem("trending-language")).toBe("zh-CN");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("renders tag-like text literally and hides the toggle when the texts match", async () => {
    const payload = JSON.parse(data);
    const repo = payload.editions[0].repos[0];
    repo.original = {
      description: "<b>origin</b>",
      paragraphs: ["<b>source</b>"],
    };
    repo.translations.en = repo.original;
    await mountViewer(async () => Response.json(payload));
    expect(element("description").textContent).toBe("<b>origin</b>");
    expect(element("readme-body").textContent).toBe("<b>source</b>");
    expect(element("card").querySelector("b")).toBeNull();
    expect(element("original").hidden).toBe(true);
  });
});

describe("S-02 delayed edition notice", () => {
  it.each([
    ["2026-12-11T00:59:59Z", true],
    ["2026-12-11T01:00:00Z", false],
  ] as const)("applies the 10:00 JST boundary at %s", async (time, hidden) => {
    await mountViewer(
      async () => new Response(data),
      () => new Date(time),
    );
    expect(element("notice").hidden).toBe(hidden);
    expect(element("repo-name").textContent).toBe("localsend");
  });
});
