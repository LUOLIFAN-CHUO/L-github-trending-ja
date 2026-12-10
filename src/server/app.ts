import { serve } from "@hono/node-server";
import type { ServerType } from "@hono/node-server";
import { Hono } from "hono";
import { ApiError, errorResponse } from "./errors.ts";

export function createApp(): Hono {
  const app = new Hono();

  // 05 冒頭の共通ヘッダ。JSON の応答は charset まで書く
  app.use("*", async (c, next) => {
    await next();
    if (c.res.headers.get("Content-Type") === "application/json") {
      c.res.headers.set("Content-Type", "application/json; charset=utf-8");
    }
  });
  app.use("/api/*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });

  app.notFound((c) =>
    errorResponse(c, new ApiError(404, "E-NOT-FOUND", "No such path.")),
  );

  app.onError((err, c) => {
    if (err instanceof ApiError) return errorResponse(c, err);
    console.error(`[error] ${c.req.method} ${c.req.path}: ${err.message}`);
    return errorResponse(
      c,
      new ApiError(500, "E-INTERNAL", "Unexpected server error."),
    );
  });

  return app;
}

/** 127.0.0.1 だけで待ち受ける（N-03、06 §1） */
export function listen(app: Hono, port: number): Promise<ServerType> {
  return new Promise((resolve) => {
    const server = serve(
      { fetch: app.fetch, port, hostname: "127.0.0.1" },
      () => resolve(server),
    );
  });
}
