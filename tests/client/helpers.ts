import { readFileSync } from "node:fs";
import { join } from "node:path";
import { vi } from "vitest";

// happy-dom の環境では import.meta.url が file: でないため、リポジトリの根から読む
const indexHtml = readFileSync(
  join(process.cwd(), "src/client/index.html"),
  "utf8",
);

/** 画面の HTML（src/client/index.html の body）を happy-dom の文書に入れる */
export function mountPage(): void {
  const body = indexHtml.slice(
    indexHtml.indexOf("<body>") + "<body>".length,
    indexHtml.indexOf("</body>"),
  );
  document.body.innerHTML = body;
}

export type Repo = {
  owner: string;
  name: string;
  description: string | null;
  language: string | null;
  stars: number;
  starsToday: number;
};

export function repo(overrides: Partial<Repo> = {}): Repo {
  return {
    owner: "magnitudedev",
    name: "magnitude",
    description: "Open source inference engine",
    language: "Rust",
    stars: 14808,
    starsToday: 1598,
    ...overrides,
  };
}

export function repos(n: number): Repo[] {
  return Array.from({ length: n }, (_, i) =>
    i === 0
      ? repo()
      : repo({
          owner: `owner${i + 1}`,
          name: `repo${i + 1}`,
          stars: 100 + i,
          starsToday: 10 + i,
        }),
  );
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export function apiError(
  status: number,
  code: string,
  details?: Record<string, unknown>,
): Response {
  return json(status, {
    error: { code, message: "x", ...(details ? { details } : {}) },
  });
}

type Route = (init: RequestInit | undefined) => Response | Promise<Response>;

/**
 * 画面からの fetch を差し替える。キーは "GET /api/trending" の形。
 * 呼ばれた要求は calls に残る。キーの無い要求は 404 E-NOT-FOUND。
 */
export function stubFetch(routes: Record<string, Route>) {
  const calls: string[] = [];
  const fetch = vi.fn(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      const key = `${(init?.method ?? "GET").toUpperCase()} ${new URL(url, "http://localhost").pathname}`;
      calls.push(key);
      const route = routes[key];
      return route ? route(init) : apiError(404, "E-NOT-FOUND");
    },
  );
  vi.stubGlobal("fetch", fetch);
  return { calls, routes };
}

/** 外から応答を返すまで待たせる要求 */
export function deferred() {
  let resolve!: (res: Response) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<Response>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** 画面の非同期の処理（fetch の応答の後の描画）が済むまで待つ */
export async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0);
    else await new Promise((r) => setTimeout(r, 0));
  }
}

export const $ = (id: string) => document.getElementById(id) as HTMLElement;
export const visible = (id: string) => !$(id).hidden;

export function press(
  key: string,
  init: KeyboardEventInit = {},
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  document.body.dispatchEvent(event);
  return event;
}
