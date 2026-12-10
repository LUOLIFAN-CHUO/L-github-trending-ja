import { lexer, type Token, type Tokens } from "marked";
import { readLimited } from "./body.ts";
import { ApiError } from "./errors.ts";
import { USER_AGENT } from "./trending.ts";

const MAX_CHARS = 400;
const MAX_PARAGRAPHS = 20;
const TIMEOUT_MS = 10_000;
/** 冒頭の 400 文字には十分な量だけ読む（05 API-02 Process 3） */
const MAX_BODY_BYTES = 512 * 1024;

export type Excerpt = { paragraphs: string[]; truncated: boolean };

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] !== "#") return ENTITIES[ref.toLowerCase()] ?? whole;
    const code =
      ref[1] === "x" || ref[1] === "X"
        ? parseInt(ref.slice(2), 16)
        : Number(ref.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** 段落・リストの項目の中の文字。画像と HTML タグは除き、script / style の中身も残さない */
function inlineText(tokens: Token[]): string {
  let out = "";
  let hidden = 0;
  for (const token of tokens) {
    switch (token.type) {
      case "html": {
        const tag = (token as Tokens.HTML).text;
        if (/^<(script|style)\b/i.test(tag)) hidden++;
        else if (/^<\/(script|style)\b/i.test(tag))
          hidden = Math.max(0, hidden - 1);
        break;
      }
      case "image":
      case "checkbox":
        break;
      case "br":
        out += " ";
        break;
      case "codespan":
      case "escape":
        if (!hidden) out += token.text;
        break;
      case "text":
        if (hidden) break;
        out += token.tokens
          ? inlineText(token.tokens)
          : decodeEntities(token.text);
        break;
      default:
        // strong・em・del・link は中の文字だけ（リンクは文字だけ残す）
        if (!hidden && "tokens" in token && token.tokens)
          out += inlineText(token.tokens);
    }
  }
  return out;
}

const tidy = (text: string) =>
  text
    .replace(/^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i, "")
    .replace(/\s+/g, " ")
    .trim();

/** 本文の段落を順に集める。見出し・コードブロック・表・HTML のかたまり・水平線・空行は捨てる */
function collect(tokens: Token[], out: string[]): void {
  for (const token of tokens) {
    if (token.type === "paragraph" || token.type === "text") {
      out.push(tidy(inlineText((token as Tokens.Paragraph).tokens ?? [token])));
    } else if (token.type === "blockquote") {
      collect((token as Tokens.Blockquote).tokens, out);
    } else if (token.type === "list") {
      for (const item of (token as Tokens.List).items) {
        const own = item.tokens.filter((t) => t.type !== "list");
        out.push(
          tidy(
            own
              .map((t) =>
                "tokens" in t && t.tokens ? inlineText(t.tokens) : "",
              )
              .join(" "),
          ),
        );
        collect(
          item.tokens.filter((t) => t.type === "list"),
          out,
        );
      }
    }
  }
}

/**
 * README の冒頭を取り出す（R-05-1、05 API-02 Process 5）。
 * 文字数は Unicode のコードポイントで数え、400 文字か 20 段落で切ったら末尾に「…」を付ける
 */
export function extractExcerpt(markdown: string): Excerpt {
  const all: string[] = [];
  collect(lexer(markdown), all);
  const paragraphs: string[] = [];
  let used = 0;
  for (const text of all.filter((p) => p.length > 0)) {
    const chars = Array.from(text);
    const left = MAX_CHARS - used;
    if (paragraphs.length === MAX_PARAGRAPHS || left === 0) {
      paragraphs[paragraphs.length - 1] += "…";
      return { paragraphs, truncated: true };
    }
    if (chars.length > left) {
      paragraphs.push(`${chars.slice(0, left).join("")}…`);
      return { paragraphs, truncated: true };
    }
    paragraphs.push(text);
    used += chars.length;
  }
  return { paragraphs, truncated: false };
}

/** x-ratelimit-reset（UNIX 秒）までの分。切り上げ、最小 1（R-05-4） */
export function retryAfterMinutes(reset: string | null, now: Date): number {
  const minutes = Math.ceil((Number(reset) * 1000 - now.getTime()) / 60_000);
  return Number.isFinite(minutes) ? Math.max(1, minutes) : 1;
}

export type ReadmeFetch =
  { status: "ok"; markdown: string } | { status: "none" };

/** GitHub から README の Markdown を取る（05 API-02 Process 3・4）。失敗は ApiError で投げる */
export async function fetchReadme(
  fetchFn: typeof fetch,
  owner: string,
  name: string,
  now: () => Date,
  log: (line: string) => void,
  options: { readToken?: string; rejectOversize?: boolean } = {},
): Promise<ReadmeFetch> {
  const url = `https://api.github.com/repos/${owner}/${name}/readme`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  let body: string;
  try {
    res = await fetchFn(url, {
      headers: {
        Accept: "application/vnd.github.raw+json",
        "User-Agent": USER_AGENT,
        ...(options.readToken
          ? { Authorization: `Bearer ${options.readToken}` }
          : {}),
      },
      signal: controller.signal,
    });
    body = await readLimited(
      res,
      MAX_BODY_BYTES,
      options.rejectOversize && res.ok,
    );
  } catch (err) {
    log(`[github] ${url} E-README-FAILED ${(err as Error).message}`);
    throw new ApiError(502, "E-README-FAILED", "Could not read the README.");
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 200) return { status: "ok", markdown: body };
  if (res.status === 404) return { status: "none" };
  if (
    (res.status === 403 || res.status === 429) &&
    (res.headers.get("x-ratelimit-remaining") === "0" ||
      (options.rejectOversize &&
        (res.status === 429 || res.headers.has("retry-after"))))
  ) {
    const minutes = retryAfterMinutes(
      res.headers.get("x-ratelimit-reset"),
      now(),
    );
    log(`[github] ${url} E-GITHUB-RATE-LIMITED retry after ${minutes} min`);
    throw new ApiError(
      503,
      "E-GITHUB-RATE-LIMITED",
      "GitHub rate limit reached.",
      {
        retryAfterMinutes: minutes,
      },
    );
  }
  log(`[github] ${url} E-README-FAILED ${res.status}`);
  throw new ApiError(502, "E-README-FAILED", "Could not read the README.");
}
