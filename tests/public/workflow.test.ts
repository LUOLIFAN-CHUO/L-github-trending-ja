import { readFile } from "node:fs/promises";
import { describe, expect, it, vi } from "vitest";
import { parseCatalog } from "../../src/public/catalog.ts";
import {
  readPrevious,
  verifyPublicCatalog,
  wranglerVersionId,
} from "../../src/public/run-publish.ts";

describe("JOB-02 workflow", () => {
  it("queues run for the same environment and only deploys a prepared candidate", async () => {
    const workflow = await readFile(
      ".github/workflows/publish-site.yml",
      "utf8",
    );
    expect(workflow).toMatch(/cron: ["']17 23 \* \* \*["']/);
    expect(workflow).toContain("workflow_dispatch:");
    expect(workflow).toContain("permissions:\n  contents: read");
    expect(workflow).toContain(
      "TRENDING_READ_TOKEN: ${{ secrets.TRENDING_READ_TOKEN || github.token }}",
    );
    expect(workflow).toMatch(
      /retry_readmes:\n +description: .*\n +type: boolean\n +default: false/,
    );
    expect(workflow).toContain(
      "RETRY_READMES: ${{ inputs.retry_readmes || false }}",
    );
    expect(workflow).toContain("cancel-in-progress: false");
    expect(workflow).toContain(
      "group: github-trending-publish-${{ inputs.environment || 'preview' }}",
    );
    expect(workflow).toContain(
      "environment: ${{ inputs.environment || 'preview' }}",
    );
    expect(workflow).toContain("timeout-minutes: 15");
    expect(workflow).toContain("steps.prepare.outputs.publish == 'true'");
    expect(workflow).toMatch(/npm run publish:site -- verify/);
    expect(workflow).not.toMatch(
      /^\s+(push|pull_request|pull_request_target):/m,
    );
  });

  it("accepts a missing catalog only in an explicitly initial run", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => new Response(null, { status: 404 }));
    const url = "https://site.example/data/catalog.json";
    expect(await readPrevious(url, true, fetchFn)).toBeNull();
    await expect(readPrevious(url, false, fetchFn)).rejects.toThrow();
    await expect(
      readPrevious(url, true, async () => new Response("{broken")),
    ).rejects.toThrow();
  });

  it("checks full catalog equality after publishing and retries transient mismatches", async () => {
    const expected = parseCatalog(
      await readFile("tests/fixtures/public-catalog.json"),
    );
    const mismatch = structuredClone(expected);
    mismatch.editions[0].repos[0].stars++;
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(mismatch))
      .mockResolvedValueOnce(Response.json(expected));
    expect(
      await verifyPublicCatalog(
        "https://site.example/data/catalog.json",
        expected,
        {
          fetchFn,
          timeoutMs: 500,
          pauseMs: 0,
        },
      ),
    ).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(
      await verifyPublicCatalog(
        "https://site.example/data/catalog.json",
        expected,
        {
          fetchFn: async () => Response.json(mismatch),
          timeoutMs: 30,
          pauseMs: 5,
        },
      ),
    ).toBe(false);
  });

  it("keeps the deployment ID without echoing arbitrary provider text", () => {
    const sentinel = "supplied-by-provider-do-not-log";
    expect(
      wranglerVersionId(
        JSON.stringify({ type: "wrangler-session", credential: sentinel }) +
          "\n" +
          JSON.stringify({
            type: "deploy",
            version_id: "release-12",
            arbitrary: sentinel,
          }),
      ),
    ).toBe("release-12");
    expect(
      wranglerVersionId('{"type":"deploy","version_id":"a\\n[unsafe]"}'),
    ).toBeNull();
  });
});
