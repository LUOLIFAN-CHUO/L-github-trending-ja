import { readFileSync } from "node:fs";
import { createApp, listen } from "./app.ts";
import { createStore, dataDir, loadSnapshot } from "./store.ts";

const pkg = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
) as {
  name: string;
  version: string;
};
const port = Number(process.env.PORT ?? 8787);
const log = (line: string) => console.log(line);

const dir = dataDir(process.env);
const store = createStore({ dir, initial: await loadSnapshot(dir, log), log });
const app = createApp({
  store,
  fetch: globalThis.fetch,
  now: () => new Date(),
  log,
});

await listen(app, port);
console.log(`${pkg.name} ${pkg.version} — http://localhost:${port}`);
