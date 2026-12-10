import { CATALOG_PATH, MAX_CATALOG_BYTES, parseCatalog } from "./catalog.ts";
import type { Catalog } from "./catalog.ts";

type CatalogResult =
  | { status: "ok"; catalog: Catalog }
  | { status: "empty" }
  | { status: "error" };

async function readBytes(response: Response): Promise<Uint8Array> {
  if (!response.body) throw new Error("Missing catalog body");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_CATALOG_BYTES) {
        await reader.cancel();
        throw new Error("Catalog exceeds 4 MiB");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

export async function readCatalog(
  fetchFn: typeof fetch = fetch,
  url = CATALOG_PATH,
): Promise<CatalogResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetchFn(url, { signal: controller.signal });
    if (!response.ok) {
      await response.body?.cancel();
      return { status: response.status === 404 ? "empty" : "error" };
    }
    return { status: "ok", catalog: parseCatalog(await readBytes(response)) };
  } catch {
    return { status: "error" };
  } finally {
    clearTimeout(timer);
  }
}
