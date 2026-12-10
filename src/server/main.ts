import { readFileSync } from "node:fs";
import { createApp, listen } from "./app.ts";

const pkg = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
) as {
  name: string;
  version: string;
};
const port = Number(process.env.PORT ?? 8787);

await listen(createApp(), port);
console.log(`${pkg.name} ${pkg.version} — http://localhost:${port}`);
