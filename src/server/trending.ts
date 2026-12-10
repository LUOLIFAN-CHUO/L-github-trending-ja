import { load } from "cheerio";
import { readLimited } from "./body.ts";
import { ApiError } from "./errors.ts";
import type { Repo } from "./store.ts";

const OWNER = /^[A-Za-z0-9-]{1,39}$/;
const NAME = /^[A-Za-z0-9._-]{1,100}$/;

export function isValidOwner(owner: string): boolean {
  return OWNER.test(owner);
}

export function isValidName(name: string): boolean {
  return NAME.test(name) && name !== "." && name !== "..";
}

function toCount(text: string | undefined): number {
  const digits = (text ?? "").replace(/[,\s]/g, "");
  return /^\d+$/.test(digits) ? Number(digits) : 0;
}

/** github.com/trending の HTML から件を掲載順に読む（05 API-04 Process 4）。0 件なら空の配列 */
export function parseTrending(html: string): Repo[] {
  const $ = load(html);
  const repos: Repo[] = [];
  const seen = new Set<string>();

  $("article.Box-row").each((_, el) => {
    if (repos.length >= 100) return false;
    const row = $(el);
    const parts = (row.find("h2 a").first().attr("href") ?? "").split("/");
    // href は "/{owner}/{name}" の形だけを受け付ける
    if (parts.length !== 3 || parts[0] !== "") return;
    const [, owner, name] = parts;
    if (!isValidOwner(owner) || !isValidName(name)) return;
    // store.ts がこのファイルの判定を使うので、循環しないよう repoKey は読み込まない
    const key = `${owner}/${name}`;
    if (seen.has(key)) return;
    seen.add(key);

    const description = row.find("p").first().text().trim();
    const language = row
      .find('[itemprop="programmingLanguage"]')
      .first()
      .text()
      .trim();
    const today = /([\d,]+) stars? today/.exec(row.text());
    repos.push({
      owner,
      name,
      // 文字数はコードポイントで数える（05 冒頭）
      description: description
        ? Array.from(description).slice(0, 1000).join("")
        : null,
      language: language || null,
      stars: toCount(row.find('a[href$="/stargazers"]').first().text()),
      starsToday: toCount(today?.[1]),
    });
  });
  return repos;
}

export const TRENDING_URL = "https://github.com/trending";
export const USER_AGENT = "github-trending-viewer";
const TIMEOUT_MS = 10_000;
/** ページの大きさの上限（05 API-04 Process 2）。超えた分は読まない */
const MAX_BODY_BYTES = 5 * 1024 * 1024;

/**
 * 今日・全言語のトレンドを取りに行き、件を返す（05 API-04 Process 2〜5）。
 * 失敗は ApiError で投げる。
 */
export async function fetchTrending(
  fetchFn: typeof fetch,
  log: (line: string) => void,
): Promise<Repo[]> {
  const controller = new AbortController();
  // setTimeout で止める（テストの偽のタイマーで進められるように）
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  let body: string;
  try {
    res = await fetchFn(TRENDING_URL, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
      signal: controller.signal,
    });
    body = await readLimited(res, MAX_BODY_BYTES);
  } catch (err) {
    log(
      `[github] ${TRENDING_URL} E-UPSTREAM-UNREACHABLE ${(err as Error).message}`,
    );
    throw new ApiError(
      502,
      "E-UPSTREAM-UNREACHABLE",
      "Could not reach github.com.",
    );
  } finally {
    clearTimeout(timer);
  }
  if (res.status < 200 || res.status > 299) {
    log(`[github] ${TRENDING_URL} E-UPSTREAM-STATUS ${res.status}`);
    throw new ApiError(
      502,
      "E-UPSTREAM-STATUS",
      "github.com returned an error.",
      { status: res.status },
    );
  }
  const repos = parseTrending(body);
  if (repos.length === 0) {
    log(`[github] ${TRENDING_URL} E-UPSTREAM-PARSE no repositories found`);
    throw new ApiError(
      502,
      "E-UPSTREAM-PARSE",
      "No repositories could be read from the trending page.",
    );
  }
  return repos;
}
