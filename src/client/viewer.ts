// 画面 S-01 の状態と操作（03 の状態表・操作表）
import { getTrending, refreshTrending, type Repo } from "./api.ts";
import {
  $,
  bump,
  fmtFetched,
  listFailureReason,
  renderCard,
  toast,
  updateWallpaper,
  type Slide,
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
  /** 保存した一覧を出したまま更新している（03「正常・更新中」） */
  let updating = false;

  function render(direction?: Slide): void {
    const ok = screen === "ok";
    const busy = screen === "loading" || updating;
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
    if (ok) renderCard(repos, index, direction);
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

  /**
   * 更新（F-08）。保存した一覧があればカードを出したまま取り直し、無ければ読込中にする。
   * 更新中の押下は何もしない（R-08-2）
   */
  async function refresh(): Promise<void> {
    if (updating || screen === "loading" || screen === "initial") return;
    if (screen !== "ok") return fetchList();
    updating = true;
    render();
    const result = await refreshTrending();
    updating = false;
    if (result.ok) {
      show(result.data);
      render();
    } else {
      // 表示中の件・位置はそのまま（R-06-4）
      render();
      toast(`更新失败：${listFailureReason(result.error)}`, 4000);
    }
  }

  /** → / ← で送る。端では動かずに知らせて揺らす（F-03） */
  function go(delta: 1 | -1): void {
    const next = index + delta;
    if (next >= repos.length) {
      toast("已经是最后一个了");
      bump("bump-end");
      return;
    }
    if (next < 0) {
      toast("已经是第一个了");
      bump("bump-start");
      return;
    }
    index = next;
    render(delta > 0 ? "slide-next" : "slide-prev");
  }

  /** 表示中の件の GitHub ページだけを新しいタブで開く（R-04-1, R-04-3） */
  function openOnGitHub(): void {
    const r = repos[index];
    window.open(
      `https://github.com/${r.owner}/${r.name}`,
      "_blank",
      "noopener",
    );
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
      // 修飾キー付きはブラウザの操作に任せる（R-03-3, R-04-2）
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key === "r" || e.key === "R") {
        void refresh();
      } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        if (screen !== "ok") return;
        e.preventDefault();
        go(e.key === "ArrowRight" ? 1 : -1);
      } else if (e.key === "Enter") {
        if (e.shiftKey) return;
        if (screen === "ok") {
          e.preventDefault();
          openOnGitHub();
        } else if (screen === "empty" || screen === "error") {
          e.preventDefault();
          void fetchList();
        }
      }
    },
    on,
  );
  $("retry").addEventListener("click", () => void fetchList(), on);
  $("refresh").addEventListener(
    "click",
    () => {
      void refresh();
      $("refresh").blur();
    },
    on,
  );
  $("fetch-first").addEventListener("click", () => void fetchList(), on);

  updateWallpaper([], 0);
  void open();
  return { dispose: () => listeners.abort() };
}
