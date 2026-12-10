// 画面の描画（モックの renderCard・updateWallpaper・fmtFetched を写したもの。03「実装への転記」）
import type { ApiFailure, Repo } from "./api.ts";

export const $ = (id: string) => document.getElementById(id) as HTMLElement;

const fmt = (n: number) => n.toLocaleString("en-US");

/** 取得時刻: 今日なら HH:MM、それ以前なら M月D日 HH:MM（R-02-6） */
export function fmtFetched(d: Date, now: Date): string {
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  return sameDay ? hm : `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
}

/** 一覧の取得・更新の失敗の原因（R-06-1, R-06-5。03 エラー表示表） */
export function listFailureReason(error: ApiFailure): string {
  switch (error.code) {
    case "E-UPSTREAM-UNREACHABLE":
      return "连不上 GitHub（网络不通或超时）";
    case "E-UPSTREAM-PARSE":
      return "GitHub 热榜页面的结构可能变了，暂时读不出仓库";
    case "E-UPSTREAM-STATUS":
      return `GitHub 返回了错误（${String(error.details?.status ?? "")}）`;
    default:
      return "连不上本地服务（请确认 npm start 还在运行）";
  }
}

export type Slide = "slide-next" | "slide-prev";
type CardMotion = Slide | "bump-end" | "bump-start";
const MOTIONS: CardMotion[] = [
  "slide-next",
  "slide-prev",
  "bump-end",
  "bump-start",
];

const reduceMotion = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** カードに動きのクラスを付け直す（同じクラスでも最初から動くように） */
function restartMotion(card: HTMLElement, motion: CardMotion): void {
  card.classList.remove(...MOTIONS);
  void card.offsetWidth;
  card.classList.add(motion);
}

/** 端で止まったときの揺れ（R-03-5） */
export function bump(motion: "bump-end" | "bump-start"): void {
  restartMotion($("repo-card"), motion);
}

/** 前のカードの写しを作り、押した向きへ送り出す（R-03-5。動きを減らす設定では作らない） */
function sendOffGhost(card: HTMLElement, direction: Slide): void {
  document.querySelectorAll(".repo-card.ghost").forEach((g) => g.remove());
  if (reduceMotion()) return;
  const ghost = card.cloneNode(true) as HTMLElement;
  for (const el of [
    ghost,
    ...ghost.querySelectorAll("[id],[data-id],[data-f]"),
  ]) {
    el.removeAttribute("id");
    el.removeAttribute("data-id");
    el.removeAttribute("data-f");
  }
  ghost.classList.remove(...MOTIONS);
  ghost.classList.add(
    "ghost",
    direction === "slide-next" ? "out-left" : "out-right",
  );
  ghost.setAttribute("aria-hidden", "true");
  card.after(ghost);
  ghost.addEventListener("animationend", () => ghost.remove());
}

/** カードの中身（E-05〜E-11）と位置（E-03・E-04）。direction があれば滑らせる */
export function renderCard(
  repos: Repo[],
  index: number,
  direction?: Slide,
): void {
  const r = repos[index];
  const card = $("repo-card");
  if (direction) sendOffGhost(card, direction);
  $("repo-owner").textContent = `${r.owner} /`;
  $("repo-name").textContent = r.name;
  $("today-stars").textContent = `+${fmt(r.starsToday)}`;
  $("repo-stars").textContent = fmt(r.stars);
  setDescription(r.description);
  if (r.language) {
    $("repo-lang").textContent = r.language;
    $("chip-lang").hidden = false;
  } else {
    $("chip-lang").hidden = true;
  }
  const position = $("position");
  position.textContent = "";
  const strong = document.createElement("strong");
  strong.textContent = String(index + 1);
  position.append("第 ", strong, ` / ${repos.length} 个`);
  $("progress-fill").style.width = `${((index + 1) / repos.length) * 100}%`;
  if (direction) restartMotion(card, direction);
  else card.classList.remove(...MOTIONS);
  updateWallpaper(repos, index);
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** E-18 の知らせ（端は 2 秒、更新の失敗は 4 秒） */
export function toast(text: string, ms = 2000): void {
  const t = $("toast");
  t.textContent = text;
  t.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("is-visible"), ms);
}

// ===== 壁紙: 件ごとに色面の位置が決まる。越火，琥珀色的面越大（モックのまま） =====
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function updateWallpaper(repos: Repo[], index: number): void {
  const r = rng(300 + index * 7919);
  const max = Math.max(1, ...repos.map((x) => x.starsToday));
  const h = Math.sqrt((repos[index]?.starsToday ?? 0) / max);
  const place = (
    id: string,
    x: number,
    y: number,
    size: number,
    op: number,
  ) => {
    const b = $(id);
    b.style.left = `${x}%`;
    b.style.top = `${y}%`;
    b.style.width = `${size}vmax`;
    b.style.height = `${size}vmax`;
    b.style.opacity = String(op);
  };
  place("blob-1", 5 + r() * 25, 5 + r() * 30, 48 + r() * 12, 0.9);
  place("blob-2", 50 + r() * 25, 45 + r() * 25, 50 + r() * 12, 0.9);
  place("blob-3", 45 + r() * 30, 0 + r() * 25, 26 + 26 * h, 0.35 + 0.55 * h);
  place("blob-4", 0 + r() * 30, 50 + r() * 25, 18 + 22 * h, 0.25 + 0.5 * h);
}

/** 画面で持つ README の結果（05 §6） */
export type ReadmeView =
  | { state: "loading" }
  | { state: "ok"; paragraphs: string[] }
  | { state: "none" }
  | { state: "limit"; minutes: number }
  | { state: "failed" };

/** E-12 の本文（03「カード内の状態（E-12）」）。文字としてだけ入れる（R-05-2） */
export function renderReadme(view: ReadmeView): void {
  const body = $("readme-body");
  body.className = "readme-body";
  body.textContent = "";
  if (view.state === "ok" && view.paragraphs.length > 0) {
    for (const text of view.paragraphs) {
      const p = document.createElement("p");
      p.textContent = text;
      body.append(p);
    }
    return;
  }
  body.classList.add("is-status");
  if (view.state === "loading") {
    body.classList.add("is-loading");
    body.textContent = "正在读取项目说明…";
  } else if (view.state === "ok" || view.state === "none") {
    body.textContent = "这个仓库没有项目说明（README）";
  } else if (view.state === "limit") {
    body.textContent = `项目说明暂时取不到：GitHub 访问次数已达上限，约 ${view.minutes} 分钟后恢复`;
  } else {
    body.textContent = "项目说明读取失败";
  }
}

/** E-09 の説明。外から来た文字は textContent で入れる（R-05-2, R-07-9） */
export function setDescription(text: string | null): void {
  const desc = $("repo-desc");
  if (text) {
    desc.textContent = text;
    desc.classList.remove("is-empty");
  } else {
    desc.textContent = "（没有简介）";
    desc.classList.add("is-empty");
  }
}

export type TagKind = "ok" | "original" | "loading" | "failed";

const kbdT = () => {
  const k = document.createElement("span");
  k.className = "kbd";
  k.textContent = "T";
  return k;
};

/** E-20 訳の札（03「カード内の状態（E-20）」） */
export function renderTranslationTag(kind: TagKind): void {
  const tag = $("translate-tag");
  tag.textContent = "";
  if (kind === "ok") tag.append("中文翻译 · 按 ", kbdT(), " 看原文");
  else if (kind === "original") tag.append("原文 · 按 ", kbdT(), " 看中文");
  else if (kind === "loading") tag.append("正在翻译…");
  else tag.append("翻译失败，显示原文 · 按 ", kbdT(), " 重试");
}
