// 手元のサーバーの API（05）を呼ぶ。失敗は投げずに結果として返す

export type Repo = {
  owner: string;
  name: string;
  description: string | null;
  language: string | null;
  stars: number;
  starsToday: number;
};

export type TrendingList = { fetchedAt: string; repos: Repo[] };

/** code は 05 のエラーコード。サーバーに届かない・応答が読めないときは "NETWORK" */
export type ApiFailure = { code: string; details?: Record<string, unknown> };

export type ApiResult<T> =
  { ok: true; data: T } | { ok: false; error: ApiFailure };

async function call<T>(
  path: string,
  init?: RequestInit,
): Promise<ApiResult<T>> {
  let res: Response;
  let body: unknown;
  try {
    res = await fetch(path, init);
    body = await res.json();
  } catch {
    return { ok: false, error: { code: "NETWORK" } };
  }
  if (res.ok) return { ok: true, data: body as T };
  const error = (body as { error?: ApiFailure } | null)?.error;
  return {
    ok: false,
    error:
      error && typeof error.code === "string" ? error : { code: "NETWORK" },
  };
}

/** API-01 保存した一覧の取得 */
export const getTrending = () => call<TrendingList>("/api/trending");

/** API-04 一覧の更新 */
export const refreshTrending = () =>
  call<TrendingList>("/api/trending/refresh", { method: "POST" });

export type ReadmeExcerpt = { paragraphs: string[]; truncated: boolean };

/** API-02 README の冒頭 */
export const getReadme = (owner: string, name: string) =>
  call<ReadmeExcerpt>(
    `/api/readme/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`,
  );

export type Translation = {
  description: string | null;
  paragraphs: string[];
  translated: boolean;
};

/** API-03 訳文 */
export const getTranslation = (owner: string, name: string) =>
  call<Translation>(
    `/api/translation/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`,
  );
