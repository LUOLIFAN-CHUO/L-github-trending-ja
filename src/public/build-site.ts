import { build } from "esbuild";
import {
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parseCatalog } from "./catalog.ts";

const source = fileURLToPath(new URL("./", import.meta.url));
const fontPackage = fileURLToPath(
  new URL("../../node_modules/lxgw-wenkai-screen-webfont/", import.meta.url),
);
export const SITE_ROOT = fileURLToPath(
  new URL("../../dist/site", import.meta.url),
);

async function copyFonts(site: string) {
  const fontDir = join(site, "fonts");
  await mkdir(fontDir);
  const files = await readdir(fontPackage);
  await Promise.all(
    files
      .filter(
        (name) =>
          name === "OFL.txt" || /^(?:style|lxgwwenkai[a-z]*)\.css$/.test(name),
      )
      .map((name) => copyFile(join(fontPackage, name), join(fontDir, name))),
  );
  await cp(join(fontPackage, "files"), join(fontDir, "files"), {
    recursive: true,
    filter: (path) => basename(path) === "files" || path.endsWith(".woff2"),
  });
}

export async function buildSite(
  catalog: Uint8Array,
  output = SITE_ROOT,
  analyticsToken?: string,
): Promise<void> {
  parseCatalog(catalog);
  if (analyticsToken && !/^[A-Za-z0-9_-]{1,128}$/.test(analyticsToken)) {
    throw new Error("Invalid public Web Analytics token");
  }
  const html = await readFile(join(source, "index.html"), "utf8");
  const beacon = analyticsToken
    ? `    <script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='${JSON.stringify({ token: analyticsToken })}'></script>\n`
    : "";

  const parent = dirname(output);
  await mkdir(parent, { recursive: true });
  const staging = await mkdtemp(join(parent, ".public-site-"));
  const site = join(staging, "next");
  const backup = join(staging, "previous");
  let keepBackup = false;

  try {
    await mkdir(join(site, "assets"), { recursive: true });
    await mkdir(join(site, "data"));
    const assets = await Promise.allSettled([
      writeFile(
        join(site, "index.html"),
        html.replace("  </head>", beacon + "  </head>"),
      ),
      copyFile(join(source, "assets/site.css"), join(site, "assets/site.css")),
      writeFile(join(site, "data/catalog.json"), catalog),
      copyFile(join(source, "assets/_headers"), join(site, "_headers")),
      copyFonts(site),
      build({
        entryPoints: [join(source, "main.ts")],
        bundle: true,
        format: "esm",
        platform: "browser",
        target: "es2022",
        minify: true,
        outfile: join(site, "assets/site.js"),
      }),
    ]);
    const failedAsset = assets.find((result) => result.status === "rejected");
    if (failedAsset) throw failedAsset.reason;
    const hadPrevious = await rename(output, backup).then(
      () => true,
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
        return false;
      },
    );
    try {
      await rename(site, output);
    } catch (error) {
      if (hadPrevious) {
        keepBackup = true;
        await rename(backup, output);
        keepBackup = false;
      }
      throw error;
    }
  } finally {
    if (!keepBackup) await rm(staging, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  const { values } = parseArgs({ options: { catalog: { type: "string" } } });
  if (!values.catalog) {
    console.error("Usage: npm run build:site -- --catalog <file>");
    process.exitCode = 1;
  } else {
    try {
      await buildSite(await readFile(values.catalog));
      console.log("Built dist/site");
    } catch {
      console.error(
        "Could not build the public site. Check the catalog and build inputs.",
      );
      process.exitCode = 1;
    }
  }
}
