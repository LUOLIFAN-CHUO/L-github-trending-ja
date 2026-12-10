import { ApiError } from "./errors.ts";
import { repoKey, type Repo } from "./store.ts";

export type JobResult = { done: number; failed: number; stopped: boolean };

export type JobOps = {
  /** API-02 の Process 2〜6（保存済みなら外へ要求しない） */
  readme: (repo: Repo) => Promise<unknown>;
  /** API-03 の Process 2〜9（同じ原文が保存済みなら要求しない） */
  translation: (repo: Repo) => Promise<unknown>;
  log: (line: string) => void;
  onFinished?: (result: JobResult) => void;
};

const CONCURRENCY = 3;

const codeOf = (err: unknown) =>
  err instanceof ApiError ? err.code : "E-INTERNAL";

/**
 * JOB-01 裏の取得（05 §4、R-09-3）。掲載順に同時 3 件まで「README → 訳」。
 * 失敗した件は飛ばし、上限に当たったら残りの README は取らずに訳だけ行う。
 * stop() の後は新しい要求を出さない
 */
export function startJob(repos: Repo[], ops: JobOps): { stop(): void } {
  let stopped = false;
  let rateLimited = false;
  let next = 0;
  let done = 0;
  let failed = 0;
  ops.log(`[job] JOB-01 start: ${repos.length} repos`);

  async function one(repo: Repo): Promise<void> {
    const key = repoKey(repo);
    let ok = true;
    if (!rateLimited) {
      try {
        await ops.readme(repo);
      } catch (err) {
        const code = codeOf(err);
        // README が無いのは失敗ではない（無いことを保存済み）
        if (code !== "E-README-NOT-FOUND") {
          ok = false;
          if (code === "E-GITHUB-RATE-LIMITED") rateLimited = true;
          ops.log(`[job] ${key} ${code}`);
        }
      }
    }
    if (stopped) return;
    try {
      await ops.translation(repo);
    } catch (err) {
      ok = false;
      ops.log(`[job] ${key} ${codeOf(err)}`);
    }
    if (ok) done++;
    else failed++;
  }

  async function worker(): Promise<void> {
    while (!stopped && next < repos.length) {
      await one(repos[next++]);
    }
  }

  void Promise.all(Array.from({ length: CONCURRENCY }, worker)).then(() => {
    const result = { done, failed, stopped };
    ops.log(
      `[job] JOB-01 ${stopped ? "stopped" : "finished"}: ${done} done, ${failed} failed`,
    );
    ops.onFinished?.(result);
  });

  return {
    stop: () => {
      stopped = true;
    },
  };
}
