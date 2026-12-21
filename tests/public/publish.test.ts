import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { Catalog, PublicRepo, Texts } from "../../src/public/catalog.ts";
import { parseCatalog } from "../../src/public/catalog.ts";
import { prepareCatalog } from "../../src/public/publish.ts";
import type { TranslationResult } from "../../src/public/translate.ts";

const fixture = () =>
  parseCatalog(readFileSync("tests/fixtures/public-catalog.json"));
const digest = (catalog: Catalog) =>
  createHash("sha256").update(JSON.stringify(catalog)).digest("hex");
const readyRepo = {
  owner: "localsend",
  name: "localsend",
  description: "Share files with nearby devices.",
  stars: 11,
  starsToday: 2,
  language: "Dart",
};
const readme = [
  "LocalSend is a free, open-source app for sharing files over a local network.",
];
const translations = (
  text: string | null,
  paragraphs: string[],
): TranslationResult => ({
  translations: {
    ja: { description: text, paragraphs },
    en: { description: text, paragraphs },
    "zh-CN": { description: text, paragraphs },
  },
  authFailed: false,
  usage: { requests: 1, inputTokens: 40, outputTokens: 60 },
});

function deps(iso = "2026-12-11T00:00:00Z") {
  return {
    now: () => new Date(iso),
    trending: vi.fn(async () => [readyRepo]),
    readmes: vi.fn(
      async (): Promise<
        { status: PublicRepo["readmeStatus"]; paragraphs: string[] }[]
      > => [{ status: "available", paragraphs: readme }],
    ),
    translate: vi.fn(async (texts: Texts) =>
      translations(texts.description, texts.paragraphs),
    ),
  };
}

describe("JOB-02 candidate generation", () => {
  it("reuses immutable results by source, revision and locale, keeping exactly two days", async () => {
    const previous = fixture();
    const before = digest(previous);
    const runtime = deps();
    const computed = await prepareCatalog(previous, runtime);
    expect(computed.status).toBe("ready");
    if (computed.status !== "ready")
      throw new Error("Expected a ready catalog");
    expect(computed.catalog.editions.map(({ date }) => date)).toEqual([
      "2026-12-11",
      "2026-12-10",
    ]);
    expect(runtime.translate).not.toHaveBeenCalled();
    expect(computed.catalog.editions[0].repos[0].translations.ja).toEqual(
      previous.editions[0].repos[0].translations.ja,
    );
    expect(computed.catalog.editions[0].repos[0].stars).toBe(11);
    expect(digest(previous)).toBe(before);
    const third = await prepareCatalog(
      computed.catalog,
      deps("2026-12-12T00:00:00Z"),
    );
    expect(third).toMatchObject({
      status: "ready",
      catalog: { editions: [{ date: "2026-12-12" }, { date: "2026-12-11" }] },
    });
  });

  it("only translates a missing locale and uses the date at the end of the fetch", async () => {
    const previous = fixture();
    previous.editions[0].repos[0].translations.ja = null;
    const runtime = deps();
    runtime.now = vi
      .fn()
      .mockReturnValueOnce(new Date("2026-12-11T14:59:59Z"))
      .mockReturnValueOnce(new Date("2026-12-11T15:00:01Z"));
    expect(await prepareCatalog(previous, runtime)).toMatchObject({
      status: "ready",
      date: "2026-12-12",
      usage: { requests: 1, inputTokens: 40, outputTokens: 60 },
    });
    expect(runtime.translate).toHaveBeenCalledWith(
      { description: readyRepo.description, paragraphs: readme },
      ["ja"],
    );
  });

  it("does not reuse an older translation revision or changed original text", async () => {
    const outdated = fixture();
    outdated.editions[0].repos[0].translationRevision = 2;
    const newRevision = deps();
    await expect(prepareCatalog(outdated, newRevision)).resolves.toMatchObject({
      status: "ready",
    });
    expect(newRevision.translate).toHaveBeenCalledExactlyOnceWith(
      { description: readyRepo.description, paragraphs: readme },
      ["zh-CN", "ja", "en"],
    );

    const updated = deps();
    const changed = "Now includes the web app.";
    updated.readmes.mockResolvedValue([
      { status: "available", paragraphs: [changed] },
    ]);
    await expect(prepareCatalog(fixture(), updated)).resolves.toMatchObject({
      status: "ready",
    });
    expect(updated.translate).toHaveBeenCalledExactlyOnceWith(
      { description: readyRepo.description, paragraphs: [changed] },
      ["zh-CN", "ja", "en"],
    );
  });

  it("skips same-day generation before any external call", async () => {
    const runtime = deps("2026-12-10T08:00:00Z");
    expect(await prepareCatalog(fixture(), runtime)).toEqual({
      status: "skipped",
      date: "2026-12-10",
    });
    expect(runtime.trending).not.toHaveBeenCalled();
    expect(runtime.readmes).not.toHaveBeenCalled();
    expect(runtime.translate).not.toHaveBeenCalled();
  });

  it("repairs only unavailable READMEs in place without losing the prior day", async () => {
    const previous = fixture();
    const [today, yesterday] = previous.editions;
    today.repos.splice(1, 0, yesterday.repos[0]);
    const before = digest(previous);
    const runtime = deps("2026-12-10T08:00:00Z");
    const result = await prepareCatalog(previous, runtime, {
      retryReadmes: true,
    });
    expect(runtime.trending).not.toHaveBeenCalled();
    expect(runtime.readmes).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ owner: "VOICEVOX", name: "voicevox" }),
    ]);
    expect(runtime.translate).toHaveBeenCalledExactlyOnceWith(
      { description: null, paragraphs: readme },
      ["zh-CN", "ja", "en"],
    );
    if (result.status !== "ready") throw new Error("Expected a repair");
    expect(result.readmeFailures).toBe(0);
    expect(result.catalog.editions).toEqual([
      {
        ...today,
        repos: [
          today.repos[0],
          {
            ...today.repos[1],
            readmeStatus: "available",
            original: { description: null, paragraphs: readme },
            translations: translations(null, readme).translations,
          },
          today.repos[2],
        ],
      },
      yesterday,
    ]);
    expect(digest(previous)).toBe(before);
    expect(
      await prepareCatalog(result.catalog, runtime, { retryReadmes: true }),
    ).toEqual({
      status: "skipped",
      date: today.date,
    });
    expect(runtime.readmes).toHaveBeenCalledOnce();
    expect(runtime.translate).toHaveBeenCalledOnce();
  });

  it("does not replace a catalog if retrying still fails or the date changed", async () => {
    const previous = fixture();
    previous.editions[0].repos[1].readmeStatus = "unavailable";
    const runtime = deps("2026-12-10T08:00:00Z");
    runtime.readmes.mockResolvedValue([
      { status: "unavailable", paragraphs: [] },
    ]);
    expect(
      await prepareCatalog(previous, runtime, { retryReadmes: true }),
    ).toMatchObject({
      status: "failed",
      stage: "readmes",
    });
    expect(runtime.translate).not.toHaveBeenCalled();
    const tomorrow = deps();
    expect(
      await prepareCatalog(previous, tomorrow, { retryReadmes: true }),
    ).toMatchObject({
      status: "failed",
      stage: "date",
    });
    expect(tomorrow.trending).not.toHaveBeenCalled();
    expect(tomorrow.readmes).not.toHaveBeenCalled();
  });

  it("continues with original text and no more Claude calls after an authentication failure", async () => {
    const runtime = deps();
    runtime.trending.mockResolvedValue([
      readyRepo,
      { ...readyRepo, name: "second" },
    ]);
    runtime.readmes.mockResolvedValue([
      { status: "available", paragraphs: readme },
      { status: "unavailable", paragraphs: [] },
    ]);
    runtime.translate.mockResolvedValue({
      translations: {},
      usage: { requests: 1, inputTokens: 0, outputTokens: 0 },
      authFailed: true,
    });
    const result = await prepareCatalog(null, runtime);
    expect(result).toMatchObject({
      status: "ready",
      readmeFailures: 1,
      translationFailures: 2,
      authFailed: true,
      catalog: {
        editions: [
          {
            repos: [
              {
                name: "localsend",
                original: { description: readyRepo.description },
                translations: { ja: null },
              },
              {
                name: "second",
                original: { description: readyRepo.description },
                translations: { ja: null },
              },
            ],
          },
        ],
      },
    });
    expect(runtime.translate).toHaveBeenCalledOnce();
  });

  it("leaves the last published bytes usable on upstream and validation failure", async () => {
    const previous = fixture();
    const before = digest(previous);
    const runtime = deps();
    runtime.trending.mockRejectedValueOnce(new Error("upstream failed"));
    expect(await prepareCatalog(previous, runtime)).toMatchObject({
      status: "failed",
      stage: "trending",
    });
    runtime.trending.mockResolvedValueOnce([
      { ...readyRepo, name: "../broken" },
    ]);
    expect(await prepareCatalog(previous, runtime)).toMatchObject({
      status: "failed",
      stage: "catalog",
    });
    expect(digest(previous)).toBe(before);
  });
});
