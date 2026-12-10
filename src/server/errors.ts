import type { Context } from "hono";

// 05 の全エラーコード（共通エラー形式の code）
export type ErrorCode =
  | "E-NOT-FOUND"
  | "E-FORBIDDEN"
  | "E-VALIDATION"
  | "E-INTERNAL"
  | "E-NO-DATA"
  | "E-NOT-IN-LIST"
  | "E-UPSTREAM-UNREACHABLE"
  | "E-UPSTREAM-STATUS"
  | "E-UPSTREAM-PARSE"
  | "E-README-NOT-FOUND"
  | "E-GITHUB-RATE-LIMITED"
  | "E-README-FAILED"
  | "E-TRANSLATE-AUTH"
  | "E-TRANSLATE-FAILED";

export type ErrorStatus = 400 | 403 | 404 | 500 | 502 | 503;

export type ErrorBody = {
  error: {
    code: ErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
};

/** 処理の途中で投げ、app.onError で共通エラー形式に直す */
export class ApiError extends Error {
  readonly status: ErrorStatus;
  readonly code: ErrorCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(
    status: ErrorStatus,
    code: ErrorCode,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function errorBody(
  code: ErrorCode,
  message: string,
  details?: Record<string, unknown>,
): ErrorBody {
  // details は操作ごとの表にあるときだけ付ける（05 冒頭）
  return { error: { code, message, ...(details ? { details } : {}) } };
}

export function errorResponse(c: Context, err: ApiError): Response {
  c.header("Cache-Control", "no-store");
  return c.json(errorBody(err.code, err.message, err.details), err.status);
}
