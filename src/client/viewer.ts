// 画面 S-01 の状態と操作（03 の状態表・操作表）
import {
  getReadme,
  getTranslation,
  getTrending,
  refreshTrending,
  type Repo,
  type Translation,
} from "./api.ts";
import {
  $,
  bump,
  fmtFetched,
  listFailureReason,
  renderCard,
  renderReadme,
  renderTranslationTag,
  setDescription,
  toast,
  updateWallpaper,
  type ReadmeView,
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
    if (ok) {
      renderCard(repos, index, direction);
      renderTexts();
    }
  }

  /** E-09・E-12・E-20 を、表示中の件の README・訳・原文表示から描く（03 E-20 の状態表） */
  function renderTexts(): void {
    const r = repos[index];
    const tv = translations.get(keyOf(r));
    const rv = readmes.get(keyOf(r)) ?? { state: "loading" };
    const useZh = !showOriginal && tv?.state === "ok";
    renderTranslationTag(showOriginal ? "original" : (tv?.state ?? "loading"));
    setDescription(useZh ? tv.data.description : r.description);
    renderReadme(
      useZh &&
        rv.state === "ok" &&
        tv.data.paragraphs.length === rv.paragraphs.length
        ? { state: "ok", paragraphs: tv.data.paragraphs }
        : rv,
    );
  }

  // 画面の README の使い回し（05 §6）。ページを開いている間だけ持つ
  const readmes = new Map<string, ReadmeView>();
  const keyOf = (r: Repo) => `${r.owner}/${r.name}`;
  const isShown = (key: string) =>
    screen === "ok" && keyOf(repos[index]) === key;

  // 画面の訳の使い回し（05 §6）と、原文表示（ページ全体で 1 つ。R-07-3）
  type TranslationView =
    | { state: "loading" }
    | { state: "ok"; data: Translation }
    | { state: "failed" };
  const translations = new Map<string, TranslationView>();
  let showOriginal = false;

  async function loadTranslation(r: Repo): Promise<void> {
    const key = keyOf(r);
    translations.set(key, { state: "loading" });
    if (isShown(key)) renderTexts();
    const result = await getTranslation(r.owner, r.name);
    if (translations.get(key)?.state !== "loading") return;
    translations.set(
      key,
      result.ok ? { state: "ok", data: result.data } : { state: "failed" },
    );
    if (isShown(key)) renderTexts();
  }

  async function loadReadme(r: Repo): Promise<void> {
    const key = keyOf(r);
    readmes.set(key, { state: "loading" });
    const result = await getReadme(r.owner, r.name);
    let view: ReadmeView;
    if (result.ok) view = { state: "ok", paragraphs: result.data.paragraphs };
    else if (result.error.code === "E-README-NOT-FOUND")
      view = { state: "none" };
    else if (result.error.code === "E-GITHUB-RATE-LIMITED")
      view = {
        state: "limit",
        minutes: Number(result.error.details?.retryAfterMinutes ?? 1),
      };
    else view = { state: "failed" };
    // 更新で一覧が替わった後の古い応答は捨てる
    if (readmes.get(key)?.state !== "loading") return;
    readmes.set(key, view);
    if (isShown(key)) renderTexts();
    // README の取得が終わったら（成功・無し・失敗のどれでも）訳を要求する（R-07-1 の 1）
    if (translations.get(key)?.state !== "loading") void loadTranslation(r);
  }

  /**
   * カードを出したとき: 表示中と次の 1 件の README と、README が済んだ件の訳
   * （R-05-7、R-07-6、03 操作表「カードを出す」）。失敗・上限は表示した件だけ取り直す
   */
  function prefetch(): void {
    const shown = repos[index];
    const known = readmes.get(keyOf(shown))?.state;
    if (known === undefined || known === "failed" || known === "limit")
      void loadReadme(shown);
    else if (translations.get(keyOf(shown))?.state === "failed")
      void loadTranslation(shown);
    const next = repos[index + 1];
    if (next && !readmes.has(keyOf(next))) void loadReadme(next);
    if (screen === "ok") renderTexts();
  }

  /** T: 原文 ⇔ 訳文。失敗の札のときは訳し直す（R-07-3, R-07-5） */
  function toggleTranslation(): void {
    const r = repos[index];
    if (!showOriginal && translations.get(keyOf(r))?.state === "failed") {
      void loadTranslation(r);
      return;
    }
    showOriginal = !showOriginal;
    renderTexts();
  }

  function show(list: { fetchedAt: string; repos: Repo[] }): void {
    readmes.clear();
    translations.clear();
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
      render();
      prefetch();
      return;
    }
    screen = "error";
    errorReason = listFailureReason(result.error);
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
      prefetch();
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
    prefetch();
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
      render();
      prefetch();
      return;
    }
    if (result.error.code === "E-NO-DATA") {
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
      } else if (e.key === "t" || e.key === "T") {
        if (screen !== "ok") return;
        e.preventDefault();
        toggleTranslation();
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
