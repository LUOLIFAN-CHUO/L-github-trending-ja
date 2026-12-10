import {
  mkdir,
  readFile,
  rename as fsRename,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { isValidName, isValidOwner } from "./trending.ts";

// 04 §3 の形。読み込み時にこの形でなければ「無し」として扱う（R-09-6）
const repoSchema = z.object({
  // owner / name の制約は 05 冒頭のもの。trending.ts と同じ判定を使う
  owner: z.string().refine(isValidOwner),
  name: z.string().refine(isValidName),
  description: z
    .string()
    .refine((d) => Array.from(d).length <= 1000)
    .nullable(),
  language: z.string().nullable(),
  stars: z.number().int().min(0),
  starsToday: z.number().int().min(0),
});

const readmeSchema = z.object({
  status: z.enum(["ok", "none"]),
  paragraphs: z.array(z.string()).max(20),
  truncated: z.boolean(),
  fetchedAt: z.string(),
});

const translationSchema = z.object({
  sourceHash: z.string().regex(/^[0-9a-f]{64}$/),
  description: z.string().nullable(),
  paragraphs: z.array(z.string()),
  translated: z.boolean(),
  translatedAt: z.string(),
});

const snapshotSchema = z.object({
  schemaVersion: z.literal(1),
  fetchedAt: z.string(),
  repos: z.array(repoSchema).min(1).max(100),
  readmes: z.record(z.string(), readmeSchema),
  translations: z.record(z.string(), translationSchema),
});

export type Repo = z.infer<typeof repoSchema>;
export type ReadmeEntry = z.infer<typeof readmeSchema>;
export type TranslationEntry = z.infer<typeof translationSchema>;
export type Snapshot = z.infer<typeof snapshotSchema>;

const FILE = "snapshot.json";

export function repoKey(repo: { owner: string; name: string }): string {
  return `${repo.owner}/${repo.name}`;
}

/** 保存ファイルの置き場所（06 §3） */
export function dataDir(env: Record<string, string | undefined>): string {
  const base = env.XDG_DATA_HOME || join(env.HOME ?? "", ".local", "share");
  return join(base, "github-trending-viewer");
}

/** 起動時に 1 回だけ読む。無い・壊れた・版が違うときは null（04 §6） */
export async function loadSnapshot(
  dir: string,
  log: (line: string) => void,
): Promise<Snapshot | null> {
  let text: string;
  try {
    text = await readFile(join(dir, FILE), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    log(`[store] could not read ${join(dir, FILE)}: ${(err as Error).message}`);
    return null;
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    log(`[store] ${join(dir, FILE)} is not valid JSON; treating as no data`);
    return null;
  }
  const parsed = snapshotSchema.safeParse(json);
  if (!parsed.success) {
    log(
      `[store] ${join(dir, FILE)} has an unexpected shape or schemaVersion; treating as no data`,
    );
    return null;
  }
  return parsed.data;
}

export type Store = {
  get(): Snapshot | null;
  /** 文書を丸ごと置き換える（API-04） */
  replace(next: Snapshot): Promise<void>;
  /** 今の文書から次の文書を作って書く。null か同じものを返せば書かない（API-02・API-03・JOB-01） */
  update(fn: (current: Snapshot | null) => Snapshot | null): Promise<void>;
};

export function createStore(options: {
  dir: string;
  initial: Snapshot | null;
  log: (line: string) => void;
  rename?: (from: string, to: string) => Promise<void>;
}): Store {
  const { dir, log } = options;
  const rename = options.rename ?? fsRename;
  let current = options.initial;
  // 書き込みを 1 本の列に並べる（04 §6）
  let queue: Promise<unknown> = Promise.resolve();

  async function write(next: Snapshot): Promise<void> {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const tmp = join(dir, `${FILE}.tmp`);
    await writeFile(tmp, JSON.stringify(next), { mode: 0o600 });
    await rename(tmp, join(dir, FILE));
  }

  function enqueue(fn: (s: Snapshot | null) => Snapshot | null): Promise<void> {
    const job = queue.then(async () => {
      const next = fn(current);
      if (next === null || next === current) return;
      try {
        await write(next);
      } catch (err) {
        log(
          `[store] could not write ${join(dir, FILE)}: ${(err as Error).message}`,
        );
        throw err;
      }
      // 書けてからメモリを変える。失敗した書き込みは何も残さない（R-06-3）
      current = next;
    });
    queue = job.catch(() => undefined);
    return job;
  }

  return {
    get: () => current,
    replace: (next) => enqueue(() => next),
    update: (fn) => enqueue(fn),
  };
}
