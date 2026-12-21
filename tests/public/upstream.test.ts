import { describe, expect, it, vi } from "vitest";
import {
  fetchPublicReadmes,
  fetchPublicTrending,
} from "../../src/public/upstream.ts";

const TRENDING = "https://github.com/trending";
const now = () => new Date("2026-12-10T04:00:00Z");
const rows = (count: number) =>
  Array.from(
    { length: count },
    (_, i) =>
      `<article class="Box-row"><h2><a href="/owner/repo-${i + 1}">entry</a></h2><p>A tool.</p></article>`,
  ).join("");
const repos = Array.from({ length: 5 }, (_, i) => ({
  owner: "Owner",
  name: `r-${i + 1}`,
}));

describe("JOB-02 reads GitHub", () => {
  it("keeps the first 30 ranks and reads no README outside those ranks", async () => {
    const fetchFn = vi.fn<typeof fetch>(
      async (url) =>
        new Response(url === TRENDING ? rows(32) : "A short README."),
    );
    const ranking = await fetchPublicTrending(fetchFn);
    const readmes = await fetchPublicReadmes(ranking, { fetchFn, now });
    expect(ranking.map((repo) => repo.name)).toEqual(
      Array.from({ length: 30 }, (_, i) => `repo-${i + 1}`),
    );
    expect(readmes).toHaveLength(30);
    expect(fetchFn).toHaveBeenCalledTimes(31);
    expect(fetchFn.mock.calls[0][0]).toBe(TRENDING);
    expect(
      fetchFn.mock.calls.some(([url]) => String(url).includes("/repo-31/")),
    ).toBe(false);
  });

  it("rejects an empty list or a page exceeding 5 MiB even with valid rows first", async () => {
    await expect(
      fetchPublicTrending(async () => new Response("<html></html>")),
    ).rejects.toThrow();
    await expect(
      fetchPublicTrending(
        async () => new Response(rows(1) + " ".repeat(5 * 1024 * 1024)),
      ),
    ).rejects.toThrow();
  });

  it("distinguishes missing, unreadable, oversized, and available READMEs", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("a".repeat(500)))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(new Response("a".repeat(512 * 1024 + 1)))
      .mockResolvedValueOnce(new Response("# Title only"));
    const results = await fetchPublicReadmes(repos, {
      fetchFn,
      now,
      readToken: "example-read-token",
    });
    expect(results).toEqual([
      { status: "available", paragraphs: [`${"a".repeat(399)}…`] },
      { status: "missing", paragraphs: [] },
      { status: "unavailable", paragraphs: [] },
      { status: "unavailable", paragraphs: [] },
      { status: "unavailable", paragraphs: [] },
    ]);
    expect(fetchFn.mock.calls[0][0]).toBe(
      "https://api.github.com/repos/Owner/r-1/readme",
    );
    expect(
      new Headers(fetchFn.mock.calls[0][1]?.headers).get("Authorization"),
    ).toBe("Bearer example-read-token");
  });

  it("returns an unavailable excerpt after the GitHub timeout", async () => {
    vi.useFakeTimers();
    try {
      const result = fetchPublicReadmes(repos.slice(0, 1), {
        now,
        fetchFn: async (_url, options) =>
          new Promise((_resolve, reject) => {
            options?.signal?.addEventListener("abort", () =>
              reject(options.signal!.reason),
            );
          }),
      });
      await vi.advanceTimersByTimeAsync(10_000);
      await expect(result).resolves.toEqual([
        { status: "unavailable", paragraphs: [] },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts no new README requests after GitHub throttles the job", async () => {
    const onRateLimit = vi.fn();
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(null, { status: 429, headers: { "Retry-After": "60" } }),
      )
      .mockResolvedValueOnce(new Response("Good readme."))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    expect(
      (await fetchPublicReadmes(repos, { fetchFn, now, onRateLimit })).map(
        ({ status }) => status,
      ),
    ).toEqual([
      "unavailable",
      "available",
      "missing",
      "unavailable",
      "unavailable",
    ]);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(onRateLimit).toHaveBeenCalledExactlyOnceWith();
    expect(
      new Headers(fetchFn.mock.calls[0][1]?.headers).has("Authorization"),
    ).toBe(false);
  });
});
