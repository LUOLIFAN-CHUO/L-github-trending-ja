import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import type { ClaudeClient } from "../../src/server/translate.ts";
import { translateForLocales } from "../../src/public/translate.ts";

const english = {
  description: "Send a file over Wi-Fi.",
  paragraphs: ["Keep the original link."],
};
const chinese = {
  description: "通过 Wi-Fi 发送文件。",
  paragraphs: ["保留原始链接。"],
};
const japanese = {
  description: "Wi-Fi でファイルを送信します。",
  paragraphs: ["元のリンクを残します。"],
};

function reply(value: unknown, stop_reason = "end_turn") {
  return {
    stop_reason,
    content: [{ type: "text", text: JSON.stringify(value) }],
    usage: { input_tokens: 700, output_tokens: 299 },
  };
}

function fakeClient() {
  const create = vi.fn();
  return {
    create,
    client: { messages: { create } } as unknown as ClaudeClient,
  };
}

describe("JOB-02 structured multilingual translation", () => {
  it("uses one request for three locales and copies source-language content", async () => {
    const { client, create } = fakeClient();
    create.mockResolvedValue(
      reply({ en: english, ja: japanese, "zh-CN": chinese }),
    );
    const result = await translateForLocales(client, english, [
      "zh-CN",
      "ja",
      "en",
    ]);
    expect(result.translations).toEqual({
      en: english,
      ja: japanese,
      "zh-CN": chinese,
    });
    expect(result.usage).toEqual({
      requests: 1,
      inputTokens: 700,
      outputTokens: 299,
    });
    expect(create).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "claude-haiku-5-5",
        system: expect.stringContaining("copy it exactly"),
        thinking: { type: "disabled" },
        output_config: expect.objectContaining({
          format: expect.objectContaining({ type: "json_schema" }),
        }),
      }),
      { maxRetries: 0, signal: expect.any(AbortSignal) },
    );
  });

  it("requires every requested locale so source-language text is copied instead of dropped", async () => {
    const { client, create } = fakeClient();
    create.mockResolvedValue(
      reply({ en: english, ja: japanese, "zh-CN": chinese }),
    );
    await translateForLocales(client, english, ["zh-CN", "ja", "en"]);
    const request = create.mock.calls[0][0];
    const { $defs, properties, required } = request.output_config.format.schema;
    expect(required).toEqual(["zh-CN", "ja", "en"]);
    for (const locale of ["zh-CN", "ja", "en"]) {
      const entry = properties[locale];
      const texts = entry.$ref ? $defs[entry.$ref.split("/").at(-1)] : entry;
      expect(texts.type).toBe("object");
    }
    expect(request.system).toContain("never null");
    expect(request.system).not.toContain("return null for that language");
  });

  it("validates nulls, paragraph counts and lengths per locale without retrying an invalid reply", async () => {
    const { client, create } = fakeClient();
    create.mockResolvedValue(
      reply({
        "zh-CN": { ...chinese, paragraphs: ["字".repeat(1201)] },
        ja: { ...japanese, description: null },
        en: english,
      }),
    );
    expect(
      (await translateForLocales(client, english, ["zh-CN", "ja", "en"]))
        .translations,
    ).toEqual({ "zh-CN": null, ja: null, en: english });
    expect(create).toHaveBeenCalledOnce();
  });

  it("requests only missing languages and retries a transient failure once", async () => {
    const { client, create } = fakeClient();
    create.mockRejectedValueOnce(
      new Anthropic.APIConnectionError({ message: "offline" }),
    );
    create.mockResolvedValueOnce(reply({ ja: japanese }));
    const result = await translateForLocales(client, english, ["ja"]);
    expect(result.translations).toEqual({ ja: japanese });
    expect(result.usage).toEqual({
      requests: 2,
      inputTokens: 700,
      outputTokens: 299,
    });
    expect(
      create.mock.calls[0][0].output_config.format.schema.required,
    ).toEqual(["ja"]);
  });

  it("reports authentication failure and never retries it", async () => {
    const { client, create } = fakeClient();
    create.mockRejectedValue(
      new Anthropic.AuthenticationError(
        401,
        undefined,
        "no access",
        new Headers(),
      ),
    );
    const result = await translateForLocales(client, english, ["ja"]);
    expect(result).toEqual({
      translations: { ja: null },
      usage: { requests: 1, inputTokens: 0, outputTokens: 0 },
      authFailed: true,
    });
    expect(create).toHaveBeenCalledOnce();
  });

  it("counts refused output and leaves missing translations null", async () => {
    const { client, create } = fakeClient();
    create.mockResolvedValue(reply({ ja: japanese }, "refusal"));
    const result = await translateForLocales(client, english, ["ja"]);
    expect(result.translations).toEqual({ ja: null });
    expect(result.usage).toEqual({
      requests: 1,
      inputTokens: 700,
      outputTokens: 299,
    });
    expect(create).toHaveBeenCalledOnce();
  });
});
