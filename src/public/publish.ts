import type { Repo } from "../server/store.ts";
import { sourceHash } from "../server/translate.ts";
import { japanDate, locales, parseCatalog } from "./catalog.ts";
import type { Catalog, Edition, Locale, PublicRepo, Texts } from "./catalog.ts";
import type { TranslationResult, TranslationUsage } from "./translate.ts";

const TRANSLATION_REVISION = 1;
type Translations = PublicRepo["translations"];
type Readme = { status: PublicRepo["readmeStatus"]; paragraphs: string[] };
type Runtime = {
  now: () => Date;
  trending: () => Promise<Repo[]>;
  readmes: (repos: Pick<Repo, "owner" | "name">[]) => Promise<Readme[]>;
  translate: (original: Texts, wanted: Locale[]) => Promise<TranslationResult>;
};
type Stopped =
  | { status: "skipped"; date: string }
  | { status: "failed"; stage: "date" | "trending" | "catalog" };
type Prepared =
  | Stopped
  | {
      status: "failed";
      stage: "readmes";
      date: string;
      repoCount: number;
      readmeFailures: number;
    }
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

async function dailyEdition(
  published: Edition | undefined,
  today: string,
  runtime: Runtime,
): Promise<Edition | Stopped> {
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

  return {
    date,
    fetchedAt: fetchedAt.toISOString(),
    repos: ranking.map(({ description, ...repo }) => ({
      ...repo,
      original: { description, paragraphs: [] },
      translations: blankTranslations(),
      readmeStatus: "unavailable",
      translationRevision: TRANSLATION_REVISION,
    })),
  };
}

export async function prepareCatalog(
  previous: Catalog | null,
  runtime: Runtime,
  { retryReadmes = false } = {},
): Promise<Prepared> {
  const published = previous?.editions[0];
  const today = japanDate(runtime.now());
  let edition: Edition;
  let history: Edition[];
  if (retryReadmes) {
    if (!previous || published?.date !== today)
      return { status: "failed", stage: "date" };
    edition = structuredClone(published);
    history = previous.editions.slice(1);
  } else {
    const daily = await dailyEdition(published, today, runtime);
    if ("status" in daily) return daily;
    edition = daily;
    history = published ? [published] : [];
  }

  const { date, repos } = edition;
  const targets = repos.filter((repo) => repo.readmeStatus === "unavailable");
  if (!targets.length) return { status: "skipped", date };
  const readmes = await runtime.readmes(targets);
  if (retryReadmes && readmes.every((r) => r.status === "unavailable"))
    return {
      status: "failed",
      stage: "readmes",
      date,
      repoCount: repos.length,
      readmeFailures: targets.length,
    };
  const reusable = reusableTranslations(previous);
  const usage = { requests: 0, inputTokens: 0, outputTokens: 0 };
  let authFailed = false;
  let readmeFailures = 0;
  let translationFailures = 0;

  for (const [index, repo] of targets.entries()) {
    const { status: readmeStatus, paragraphs } = readmes[index];
    repo.readmeStatus = readmeStatus;
    if (readmeStatus === "unavailable") readmeFailures++;
    if (retryReadmes && readmeStatus !== "available") continue;
    const original = repo.original;
    original.paragraphs = paragraphs;
    repo.translationRevision = TRANSLATION_REVISION;
    const translations = {
      ...(reusable.get(reuseKey(repo, original)) ?? blankTranslations()),
    };
    repo.translations = translations;

    if (original.description !== null || paragraphs.length > 0) {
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
  }

  const candidate = {
    schemaVersion: 1,
    editions: [edition, ...history],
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
