import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createApp, listen } from "./app.ts";
import { startupLines } from "./startup.ts";
import { createStore, dataDir, loadSnapshot } from "./store.ts";
import { createClaudeClient, type ClaudeClient } from "./translate.ts";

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
// Claude のクライアントは最初の翻訳のときに作る（認証情報は SDK が環境から読む。06 §4）
let claude: ClaudeClient | undefined;
const app = createApp({
  store,
  claude: () => (claude ??= createClaudeClient()),
  translateModel: process.env.TRANSLATE_MODEL || undefined,
  fetch: globalThis.fetch,
  now: () => new Date(),
  log,
});

await listen(app, port);
const saved = store.get();
for (const line of startupLines({
  name: pkg.name,
  version: pkg.version,
  port,
  file: join(dir, "snapshot.json"),
  fetchedAt: saved ? new Date(saved.fetchedAt) : null,
  env: process.env,
})) {
  log(line);
}
