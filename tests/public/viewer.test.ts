// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

function touch(type: string, y: number, time: number, x = 180) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const point = { identifier: 1, clientX: x, clientY: y };
  Object.defineProperty(event, "touches", {
    value: type === "touchmove" || type === "touchstart" ? [point] : [],
  });
  Object.defineProperty(event, "changedTouches", { value: [point] });
  Object.defineProperty(event, "timeStamp", { value: time });
  element("card").dispatchEvent(event);
  return event;
}

function swipe(
  from: number,
  to: number,
  options: { duration?: number; sideways?: number } = {},
) {
  const duration = options.duration ?? 400;
  const steps = 8;
  const moves: Event[] = [];
  touch("touchstart", from, 0);
  for (let step = 1; step <= steps; step++) {
    const ratio = step / steps;
    moves.push(
      touch(
        "touchmove",
        from + (to - from) * ratio,
        duration * ratio,
        180 + (options.sideways ?? 0) * ratio,
      ),
    );
  }
  touch("touchend", to, duration);
  return moves;
}

function scrollBox(top: number, height: number, content: number) {
  const card = element("card");
  Object.defineProperty(card, "scrollTop", { value: top, writable: true });
  Object.defineProperty(card, "clientHeight", { value: height });
  Object.defineProperty(card, "scrollHeight", { value: content });
}

describe("S-02 touch paging", () => {
  beforeEach(() => {
    // happy-dom never finishes animations; settle synchronously instead.
    vi.spyOn(HTMLElement.prototype, "animate").mockImplementation(
      () => undefined as unknown as Animation,
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("moves to the next card on an upward swipe and back on a downward one", async () => {
    await mountViewer(async () => new Response(data));
    const moves = swipe(600, 300);
    expect(element("repo-name").textContent).toBe("drawio");
    expect(element("count").textContent).toBe("2 / 2");
    expect(moves.at(-1)?.defaultPrevented).toBe(true);
    swipe(300, 600);
    expect(element("repo-name").textContent).toBe("localsend");
    expect(element("count").textContent).toBe("1 / 2");
    expect(element("card").style.transform).toBe("");
    expect(document.querySelectorAll(".peek, .swipe-out")).toHaveLength(0);
  });

  it("shows the neighbouring card under the finger while dragging", async () => {
    await mountViewer(async () => new Response(data));
    touch("touchstart", 600, 0);
    touch("touchmove", 590, 20);
    touch("touchmove", 540, 60);
    const peek = document.querySelector<HTMLElement>(".peek");
    expect(peek?.querySelector(".repo-name")?.textContent).toBe("drawio");
    expect(peek?.querySelector("[id]")).toBeNull();
    expect(peek?.inert).toBe(true);
    expect(peek?.getAttribute("aria-hidden")).toBe("true");
    expect(element("card").style.transform).toMatch(/^translateY\(-\d/);
    expect(element("repo-name").textContent).toBe("localsend");
    expect(element("count").textContent).toBe("1 / 2");
    touch("touchend", 540, 700);
    expect(element("repo-name").textContent).toBe("localsend");
    expect(document.querySelector(".peek")).toBeNull();
    expect(element("card").style.transform).toBe("");
  });

  it("follows a quick flick but ignores a short slow drag", async () => {
    await mountViewer(async () => new Response(data));
    swipe(600, 560, { duration: 600 });
    expect(element("count").textContent).toBe("1 / 2");
    swipe(600, 540, { duration: 80 });
    expect(element("count").textContent).toBe("2 / 2");
  });

  it("stays on the first and last cards", async () => {
    await mountViewer(async () => new Response(data));
    swipe(300, 600);
    expect(element("count").textContent).toBe("1 / 2");
    swipe(600, 300);
    swipe(600, 300);
    expect(element("count").textContent).toBe("2 / 2");
    expect(document.querySelector(".peek")).toBeNull();
  });

  it("leaves a sideways swipe and a pinch alone", async () => {
    await mountViewer(async () => new Response(data));
    const moves = swipe(600, 580, { sideways: 240 });
    expect(element("count").textContent).toBe("1 / 2");
    expect(moves.some((move) => move.defaultPrevented)).toBe(false);
  });

  it("scrolls a long card first and pages only from its edge", async () => {
    await mountViewer(async () => new Response(data));
    scrollBox(100, 500, 900);
    const moves = swipe(600, 300);
    expect(element("count").textContent).toBe("1 / 2");
    expect(moves.some((move) => move.defaultPrevented)).toBe(false);
    element("card").scrollTop = 400;
    swipe(600, 300);
    expect(element("count").textContent).toBe("2 / 2");
    expect(element("card").scrollTop).toBe(0);
  });

  it("pages without following the finger when motion is reduced", async () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: true,
    } as MediaQueryList);
    await mountViewer(async () => new Response(data));
    touch("touchstart", 600, 0);
    touch("touchmove", 500, 100);
    expect(document.querySelector(".peek")).toBeNull();
    expect(element("card").style.transform).toBe("");
    touch("touchmove", 300, 300);
    touch("touchend", 300, 300);
    expect(element("count").textContent).toBe("2 / 2");
  });
});
