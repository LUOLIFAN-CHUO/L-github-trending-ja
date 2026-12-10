import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { listen } from "../../../src/server/app.ts";
import { startApp, tempDataDir } from "./helpers.ts";

describe("共通（05 冒頭、TC-27）", () => {
  let close: (() => void) | undefined;
  afterEach(() => close?.());

  it("127.0.0.1 だけで待ち受ける", async () => {
    const { app } = await startApp(await tempDataDir());
    const server = await listen(app, 0);
    close = () => server.close();
    expect((server.address() as AddressInfo).address).toBe("127.0.0.1");
  });

  it("/api/ 以下の知らないパスは 404 E-NOT-FOUND（details なし）", async () => {
    const { app } = await startApp(await tempDataDir());
    const res = await app.request("/api/unknown");
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toBe(
      "application/json; charset=utf-8",
    );
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body).toEqual({
      error: { code: "E-NOT-FOUND", message: expect.any(String) },
    });
  });

  it("配信するパスに無いものも 404 E-NOT-FOUND", async () => {
    const { app } = await startApp(await tempDataDir());
    const res = await app.request("/nothing-here.txt");
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("E-NOT-FOUND");
  });
});
