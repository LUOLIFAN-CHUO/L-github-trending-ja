import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { MAX_CATALOG_BYTES, parseCatalog } from "../../src/public/catalog.ts";
import { readCatalog } from "../../src/public/read-catalog.ts";

const bytes = readFileSync(
  new URL("../fixtures/public-catalog.json", import.meta.url),
);
const valid = () => JSON.parse(bytes.toString("utf8"));
const encode = (value: unknown) =>
  new TextEncoder().encode(JSON.stringify(value));

describe("T-04 public catalog", () => {
  it("keeps ranking order and selects the latest Japan date", () => {
    const catalog = parseCatalog(bytes);
    expect(catalog.editions.map(({ date }) => date)).toEqual([
      "2026-12-10",
      "2026-12-09",
    ]);
    expect(catalog.editions[0].repos.map(({ name }) => name)).toEqual([
      "localsend",
      "drawio",
    ]);
  });

  it.each([
    [
      "unsupported version",
      (data) => {
        data.schemaVersion = 2;
      },
    ],
    [
      "unsorted days",
      (data) => {
        data.editions.reverse();
      },
    ],
    [
      "duplicate day",
      (data) => {
        data.editions[1] = data.editions[0];
      },
    ],
    [
      "wrong Japan date",
      (data) => {
        data.editions[0].fetchedAt = "2026-12-09T14:59:59Z";
      },
    ],
    [
      "invalid calendar date",
      (data) => {
        data.editions[0].date = "2026-02-29";
      },
    ],
    [
      "unsafe coordinate",
      (data) => {
        data.editions[0].repos[0].name = "..";
      },
    ],
    [
      "duplicate coordinate",
      (data) => {
        const repo = data.editions[0].repos[0];
        data.editions[0].repos.push({
          ...repo,
          owner: repo.owner.toUpperCase(),
        });
      },
    ],
    [
      "invalid count",
      (data) => {
        data.editions[0].repos[0].stars = Number.MAX_SAFE_INTEGER + 1;
      },
    ],
    [
      "no translation key",
      (data) => {
        delete data.editions[0].repos[0].translations.ja;
      },
    ],
    [
      "mismatched paragraphs",
      (data) => {
        data.editions[0].repos[0].translations.ja.paragraphs = [];
      },
    ],
    [
      "overlong original",
      (data) => {
        data.editions[0].repos[0].original.paragraphs = ["あ".repeat(401)];
      },
    ],
  ] as [string, (data: ReturnType<typeof valid>) => void][])(
    "rejects %s",
    (_, mutate) => {
      const data = valid();
      mutate(data);
      expect(() => parseCatalog(encode(data))).toThrow();
    },
  );

  it("accepts 30 repositories and rejects a 31st", () => {
    const data = valid();
    const edition = data.editions[0];
    const repo = edition.repos[0];
    edition.repos = Array.from({ length: 30 }, (_, index) => ({
      ...repo,
      name: `repo-${index}`,
    }));
    expect(parseCatalog(encode(data)).editions[0].repos).toHaveLength(30);
    edition.repos.push({ ...repo, name: "repo-30" });
    expect(() => parseCatalog(encode(data))).toThrow();
  });

  it("counts bytes before parsing and rejects invalid UTF-8", () => {
    const padded = Buffer.alloc(MAX_CATALOG_BYTES + 1, 32);
    bytes.copy(padded);
    expect(
      parseCatalog(padded.subarray(0, MAX_CATALOG_BYTES)).schemaVersion,
    ).toBe(1);
    expect(() => parseCatalog(padded)).toThrow();
    expect(() => parseCatalog(Uint8Array.from([0xff, ...bytes]))).toThrow();
  });
});

describe("API-05 public catalog reader", () => {
  it("requests the same-origin catalog and returns the validated editions", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(validBytes()));
    const result = await readCatalog(request);
    expect(result).toMatchObject({
      status: "ok",
      catalog: { schemaVersion: 1 },
    });
    expect(request).toHaveBeenCalledWith(
      "/data/catalog.json",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it.each([
    [new Response(null, { status: 404 }), "empty"],
    [new Response(null, { status: 503 }), "error"],
    [new Response("{"), "error"],
    [Response.json({ schemaVersion: 2 }), "error"],
    [new Response("あ".repeat(1_500_000)), "error"],
  ])("maps the API response to %s", async (response, status) => {
    expect(await readCatalog(async () => response)).toEqual({ status });
  });

  it("handles network failure and cancels a timed-out read", async () => {
    expect(
      await readCatalog(async () => {
        throw new Error("offline");
      }),
    ).toEqual({ status: "error" });
    vi.useFakeTimers();
    try {
      const result = readCatalog(
        async (_, { signal } = {}) =>
          new Promise((_resolve, reject) =>
            signal?.addEventListener("abort", () => reject(signal.reason)),
          ),
      );
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await result).toEqual({ status: "error" });
    } finally {
      vi.useRealTimers();
    }
  });
});

function validBytes(): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(bytes);
}
