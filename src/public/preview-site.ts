import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { access } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SITE_ROOT } from "./build-site.ts";

export function createPreviewApp(root = SITE_ROOT): Hono {
  const app = new Hono();
  app.get("/", serveStatic({ path: join(root, "index.html") }));
  for (const path of ["/assets/*", "/data/*", "/fonts/*"]) {
    app.get(path, serveStatic({ root }));
  }
  return app;
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  await access(join(SITE_ROOT, "index.html"));
  const port = Number(process.env.PORT ?? 8788);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Invalid preview port");
  }
  const app = createPreviewApp();
  serve({ fetch: app.fetch, hostname: "127.0.0.1", port }, ({ port }) => {
    console.log(`Public site preview at http://127.0.0.1:${port}`);
  });
}
