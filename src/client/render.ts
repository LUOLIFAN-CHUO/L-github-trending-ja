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

/** カードの中身（E-05〜E-11）と位置（E-03・E-04） */
export function renderCard(repos: Repo[], index: number): void {
  const r = repos[index];
  $("repo-owner").textContent = `${r.owner} /`;
  $("repo-name").textContent = r.name;
  $("today-stars").textContent = `+${fmt(r.starsToday)}`;
  $("repo-stars").textContent = fmt(r.stars);
  const desc = $("repo-desc");
  // 外から来た文字は textContent で入れる（R-05-2, R-07-9）
  if (r.description) {
    desc.textContent = r.description;
    desc.classList.remove("is-empty");
  } else {
    desc.textContent = "（没有简介）";
    desc.classList.add("is-empty");
  }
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
  updateWallpaper(repos, index);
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
