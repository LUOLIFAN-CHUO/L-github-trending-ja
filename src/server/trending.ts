import { load } from "cheerio";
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
