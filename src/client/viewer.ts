// 画面 S-01 の状態と操作（03 の状態表・操作表）
import { getTrending, refreshTrending, type Repo } from "./api.ts";
import {
  $,
  fmtFetched,
  listFailureReason,
  renderCard,
  updateWallpaper,
} from "./render.ts";

type Screen = "initial" | "empty" | "loading" | "error" | "ok";

export type Viewer = { dispose(): void };

export function startViewer(options: { now?: () => Date } = {}): Viewer {
  const now = options.now ?? (() => new Date());
  const listeners = new AbortController();
  const on = { signal: listeners.signal };

  let screen: Screen = "initial";
  let repos: Repo[] = [];
  let fetchedAt: Date | null = null;
  let index = 0;
  let errorReason = "";

  function render(): void {
    const ok = screen === "ok";
    const busy = screen === "loading";
    $("repo-card").hidden = !ok;
    $("state-loading").hidden = screen !== "loading";
    $("state-error").hidden = screen !== "error";
    $("state-empty").hidden = screen !== "empty";
    $("fetched-at").textContent =
      ok && fetchedAt ? fmtFetched(fetchedAt, now()) : "--:--";
    $("refresh").setAttribute("aria-busy", String(busy));
    $("refresh-label").textContent = busy ? "正在更新…" : "更新";
    $("refresh-kbd").hidden = busy;
    $("position-wrap").style.visibility = ok ? "visible" : "hidden";
    $("keyhints").classList.toggle("is-dim", !ok);
    if (screen === "error") $("error-reason").textContent = errorReason;
    if (ok) renderCard(repos, index);
  }

  function show(list: { fetchedAt: string; repos: Repo[] }): void {
    repos = list.repos;
    fetchedAt = new Date(list.fetchedAt);
    index = 0;
    screen = "ok";
  }

  /** 保存した一覧が無い状態での取得（获取・重试・Enter。API-04） */
  async function fetchList(): Promise<void> {
    if (screen === "loading") return;
    screen = "loading";
    render();
    const result = await refreshTrending();
    if (result.ok) {
      show(result.data);
    } else {
      screen = "error";
      errorReason = listFailureReason(result.error);
    }
    render();
  }

  /** 開いたとき（API-01）。外へは要求しない */
  async function open(): Promise<void> {
    render();
    const result = await getTrending();
    if (result.ok) {
      show(result.data);
    } else if (result.error.code === "E-NO-DATA") {
      screen = "empty";
    } else {
      screen = "error";
      errorReason = listFailureReason(result.error);
    }
    render();
  }

  document.addEventListener(
    "keydown",
    (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key === "Enter") {
        if (e.shiftKey) return;
        if (screen === "empty" || screen === "error") {
          e.preventDefault();
          void fetchList();
        }
      }
    },
    on,
  );
  $("retry").addEventListener("click", () => void fetchList(), on);
  $("fetch-first").addEventListener("click", () => void fetchList(), on);

  updateWallpaper([], 0);
  void open();
  return { dispose: () => listeners.abort() };
}
