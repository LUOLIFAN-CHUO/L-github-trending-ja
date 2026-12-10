import { ApiError } from "./errors.ts";
import type { Repo } from "./store.ts";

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
 * README に失敗した件は訳さずに飛ばし、上限に当たったら残りの README は取らずに訳だけ行う。
 * 失敗のログは API-02・API-03 の側が 1 行出すので、ここでは開始と終了だけを出す（06 §6）。
 * stop() の後は新しい要求を出さない
 */
export function startJob(repos: Repo[], ops: JobOps): { stop(): void } {
  let stopped = false;
  let rateLimited = false;
  let next = 0;
  let done = 0;
  let failed = 0;
  ops.log(`[job] JOB-01 start: ${repos.length} repos`);

  /** 1 件を済ませたら true、失敗したら false、止められたら null */
  async function one(repo: Repo): Promise<boolean | null> {
    if (!rateLimited) {
      try {
        await ops.readme(repo);
      } catch (err) {
        const code = codeOf(err);
        if (code === "E-GITHUB-RATE-LIMITED") {
          // この件から後は README を取らずに訳だけ（05 §4）
          rateLimited = true;
          if (stopped) return null;
          await ops.translation(repo).catch(() => undefined);
          return false;
        }
        // README が無いのは失敗ではない（無いことを保存済み）。それ以外の失敗は訳さずに飛ばす
        if (code !== "E-README-NOT-FOUND") return false;
      }
    }
    if (stopped) return null;
    try {
      await ops.translation(repo);
      return true;
    } catch {
      return false;
    }
  }

  async function worker(): Promise<void> {
    while (!stopped && next < repos.length) {
      const result = await one(repos[next++]);
      if (result === true) done++;
      else if (result === false) failed++;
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
