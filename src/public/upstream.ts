import { ApiError } from "../server/errors.ts";
import { extractExcerpt, fetchReadme } from "../server/readme.ts";
import { fetchTrending } from "../server/trending.ts";
import { MAX_PUBLIC_REPOS } from "./catalog.ts";
import type { PublicRepo } from "./catalog.ts";

type Coordinate = Pick<PublicRepo, "owner" | "name">;
type PublicReadme = {
  status: PublicRepo["readmeStatus"];
  paragraphs: string[];
};
const noLog = () => {};

export async function fetchPublicTrending(fetchFn: typeof fetch = fetch) {
  const ranking = await fetchTrending(fetchFn, noLog, true);
  const seen = new Set<string>();
  return ranking
    .filter(({ owner, name }) => {
      const key = (owner + "/" + name).toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_PUBLIC_REPOS);
}

async function readExcerpt(
  fetchFn: typeof fetch,
  { owner, name }: Coordinate,
  now: () => Date,
  readToken?: string,
): Promise<PublicReadme> {
  const readme = await fetchReadme(fetchFn, owner, name, now, noLog, {
    readToken,
    rejectOversize: true,
  });
  if (readme.status === "none") return { status: "missing", paragraphs: [] };
  const { paragraphs } = extractExcerpt(readme.markdown);
  if (paragraphs.length === 0) return { status: "unavailable", paragraphs };
  if (
    paragraphs.reduce(
      (sum, paragraph) => sum + Array.from(paragraph).length,
      0,
    ) > 400
  ) {
    // 公開版の 400 文字には、抜粋末尾の省略記号も含める。
    const last = Array.from(paragraphs[paragraphs.length - 1]);
    paragraphs[paragraphs.length - 1] = last.slice(0, -2).join("") + "…";
  }
  return { status: "available", paragraphs };
}

export async function fetchPublicReadmes(
  repos: readonly Coordinate[],
  {
    fetchFn = fetch,
    now = () => new Date(),
    readToken,
    onRateLimit,
  }: {
    fetchFn?: typeof fetch;
    now?: () => Date;
    readToken?: string;
    onRateLimit?: () => void;
  } = {},
): Promise<PublicReadme[]> {
  let limited = false;
  let next = 0;
  const readmes: PublicReadme[] = repos.map(() => ({
    status: "unavailable",
    paragraphs: [],
  }));

  async function worker() {
    while (!limited && next < repos.length) {
      const index = next++;
      try {
        readmes[index] = await readExcerpt(
          fetchFn,
          repos[index],
          now,
          readToken,
        );
      } catch (error) {
        if (error instanceof ApiError && error.code === "E-GITHUB-RATE-LIMITED")
          limited = true;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(3, repos.length) }, worker));
  if (limited) onRateLimit?.();
  return readmes;
}
