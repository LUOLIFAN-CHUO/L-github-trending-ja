import type { Repo } from "../server/store.ts";
import { sourceHash } from "../server/translate.ts";
import { japanDate, locales, parseCatalog } from "./catalog.ts";
import type { Catalog, Locale, PublicRepo, Texts } from "./catalog.ts";
import type { TranslationResult, TranslationUsage } from "./translate.ts";

const TRANSLATION_REVISION = 1;
type Translations = PublicRepo["translations"];
type Readme = { status: PublicRepo["readmeStatus"]; paragraphs: string[] };
type Runtime = {
  now: () => Date;
  trending: () => Promise<Repo[]>;
  readmes: (repos: Repo[]) => Promise<Readme[]>;
  translate: (original: Texts, wanted: Locale[]) => Promise<TranslationResult>;
};
type Prepared =
  | { status: "skipped"; date: string }
  | { status: "failed"; stage: "date" | "trending" | "catalog" }
  | {
      status: "ready";
      date: string;
      catalog: Catalog;
      repoCount: number;
      readmeFailures: number;
      translationFailures: number;
      usage: TranslationUsage;
      authFailed: boolean;
    };

const blankTranslations = (): Translations => ({
  "zh-CN": null,
  ja: null,
  en: null,
});

function reuseKey(repo: Pick<Repo, "owner" | "name">, original: Texts) {
  return (
    (repo.owner + "/" + repo.name).toLowerCase() + ":" + sourceHash(original)
  );
}

function reusableTranslations(previous: Catalog | null) {
  const saved = new Map<string, Translations>();
  for (const edition of previous?.editions ?? []) {
    for (const repo of edition.repos) {
      if (repo.translationRevision !== TRANSLATION_REVISION) continue;
      const key = reuseKey(repo, repo.original);
      const merged = saved.get(key) ?? blankTranslations();
      for (const locale of locales)
        merged[locale] ??= repo.translations[locale];
      saved.set(key, merged);
    }
  }
  return saved;
}

export async function prepareCatalog(
  previous: Catalog | null,
  runtime: Runtime,
): Promise<Prepared> {
  const published = previous?.editions[0];
  const today = japanDate(runtime.now());
  if (published?.date === today) return { status: "skipped", date: today };
  if (published && published.date > today)
    return { status: "failed", stage: "date" };

  let ranking: Repo[];
  try {
    ranking = await runtime.trending();
  } catch {
    return { status: "failed", stage: "trending" };
  }
  if (!ranking.length) return { status: "failed", stage: "trending" };
  const fetchedAt = runtime.now();
  const date = japanDate(fetchedAt);
  if (published?.date === date) return { status: "skipped", date };
  if (published && published.date > date)
    return { status: "failed", stage: "date" };

  const readmes = await runtime.readmes(ranking);
  const reusable = reusableTranslations(previous);
  const repos: PublicRepo[] = [];
  const usage = { requests: 0, inputTokens: 0, outputTokens: 0 };
  let authFailed = false;
  let readmeFailures = 0;
  let translationFailures = 0;

  for (const [index, ranked] of ranking.entries()) {
    const { description, ...repo } = ranked;
    const { status: readmeStatus, paragraphs } = readmes[index];
    const original = { description, paragraphs };
    const translations = {
      ...(reusable.get(reuseKey(repo, original)) ?? blankTranslations()),
    };

    if (description !== null || paragraphs.length > 0) {
      const missing = locales.filter((locale) => translations[locale] === null);
      if (!authFailed && missing.length > 0) {
        const translated = await runtime.translate(original, missing);
        authFailed = translated.authFailed;
        usage.requests += translated.usage.requests;
        usage.inputTokens += translated.usage.inputTokens;
        usage.outputTokens += translated.usage.outputTokens;
        for (const locale of missing)
          translations[locale] = translated.translations[locale] ?? null;
      }
      if (missing.some((locale) => translations[locale] === null))
        translationFailures++;
    }
    if (readmeStatus === "unavailable") readmeFailures++;
    repos.push({
      ...repo,
      original,
      translations,
      readmeStatus,
      translationRevision: TRANSLATION_REVISION,
    });
  }

  const edition = { date, fetchedAt: fetchedAt.toISOString(), repos };
  const candidate = {
    schemaVersion: 1,
    editions: published ? [edition, published] : [edition],
  };
  try {
    const catalog = parseCatalog(
      new TextEncoder().encode(JSON.stringify(candidate)),
    );
    return {
      status: "ready",
      date,
      catalog,
      repoCount: repos.length,
      readmeFailures,
      translationFailures,
      usage,
      authFailed,
    };
  } catch {
    return { status: "failed", stage: "catalog" };
  }
}
