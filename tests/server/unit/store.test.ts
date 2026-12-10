import { mkdtemp, readFile, stat, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createStore,
  dataDir,
  loadSnapshot,
  type Snapshot,
} from "../../../src/server/store.ts";

function snapshot(name: string): Snapshot {
  return {
    schemaVersion: 1,
    fetchedAt: "2026-12-10T00:41:00.000Z",
    repos: [
      {
        owner: "o",
        name,
        description: null,
        language: null,
        stars: 1,
        starsToday: 1,
      },
    ],
    readmes: {},
    translations: {},
  };
}

let dir: string;
beforeEach(async () => {
  dir = join(
    await mkdtemp(join(tmpdir(), "gtv-store-")),
    "github-trending-viewer",
  );
});

describe("置き場所（06 §3）", () => {
  it("XDG_DATA_HOME があればその下、無ければ HOME/.local/share の下", () => {
    expect(dataDir({ XDG_DATA_HOME: "/x", HOME: "/h" })).toBe(
      "/x/github-trending-viewer",
    );
    expect(dataDir({ HOME: "/h" })).toBe(
      "/h/.local/share/github-trending-viewer",
    );
  });
});

describe("読み込み（TC-57、R-09-6）", () => {
  it("ファイルが無ければ「無し」で、ログは出さない", async () => {
    const log = vi.fn();
    expect(await loadSnapshot(dir, log)).toBeNull();
    expect(log).not.toHaveBeenCalled();
  });

  it("JSON でないファイルは「無し」で、ログに 1 行", async () => {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "snapshot.json"), "{not json");
    const log = vi.fn();
    expect(await loadSnapshot(dir, log)).toBeNull();
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("schemaVersion が 2 のファイルは「無し」で、ログに 1 行", async () => {
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, "snapshot.json"),
      JSON.stringify({ ...snapshot("a"), schemaVersion: 2 }),
    );
    const log = vi.fn();
    expect(await loadSnapshot(dir, log)).toBeNull();
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("正しいファイルはそのまま読める", async () => {
    const store = createStore({ dir, initial: null, log: vi.fn() });
    await store.replace(snapshot("a"));
    expect(await loadSnapshot(dir, vi.fn())).toEqual(snapshot("a"));
  });
});

describe("書き込み（R-09-5、04 §6）", () => {
  it("名前を変える前に止まっても、前の内容がそのまま読める", async () => {
    const good = createStore({ dir, initial: null, log: vi.fn() });
    await good.replace(snapshot("old"));
    const broken = createStore({
      dir,
      initial: snapshot("old"),
      log: vi.fn(),
      rename: () => Promise.reject(new Error("stopped before rename")),
    });
    await expect(broken.replace(snapshot("new"))).rejects.toThrow(
      "stopped before rename",
    );
    expect(broken.get()).toEqual(snapshot("old"));
    expect(await loadSnapshot(dir, vi.fn())).toEqual(snapshot("old"));
  });

  it("同時に 3 つ変えても、どの変更も欠けずに残る", async () => {
    const store = createStore({ dir, initial: snapshot("a"), log: vi.fn() });
    const add = (key: string) =>
      store.update((s) =>
        s
          ? {
              ...s,
              readmes: {
                ...s.readmes,
                [key]: {
                  status: "none",
                  paragraphs: [],
                  truncated: false,
                  fetchedAt: s.fetchedAt,
                },
              },
            }
          : s,
      );
    await Promise.all([add("o/1"), add("o/2"), add("o/3")]);
    const saved = await loadSnapshot(dir, vi.fn());
    expect(Object.keys(saved?.readmes ?? {}).sort()).toEqual([
      "o/1",
      "o/2",
      "o/3",
    ]);
  });

  it("ディレクトリは本人だけ（0700）、ファイルも本人だけ（0600）", async () => {
    const store = createStore({ dir, initial: null, log: vi.fn() });
    await store.replace(snapshot("a"));
    expect((await stat(dir)).mode & 0o777).toBe(0o700);
    expect((await stat(join(dir, "snapshot.json"))).mode & 0o777).toBe(0o600);
    expect(
      JSON.parse(await readFile(join(dir, "snapshot.json"), "utf8"))
        .schemaVersion,
    ).toBe(1);
  });
});
