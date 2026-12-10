import { describe, expect, it } from "vitest";
import {
  browserLocale,
  getLocale,
  rememberLocale,
} from "../../src/public/locale.ts";

describe("T-05 locale", () => {
  it.each([
    ["zh-TW", "zh-CN"],
    ["ja-JP", "ja"],
    ["en-GB", "en"],
    ["fr-FR", "en"],
  ] as const)("maps browser language %s to %s", (language, locale) => {
    expect(browserLocale(language)).toBe(locale);
  });

  it("uses saved language ahead of browser language", () => {
    const storage = { getItem: () => "ja" };
    expect(getLocale("zh-CN", () => storage)).toBe("ja");
  });

  it("tolerates unknown values and blocked storage", () => {
    const blocked = () => {
      throw new Error("Storage blocked");
    };
    expect(getLocale("ja-JP", () => ({ getItem: () => "unknown" }))).toBe("ja");
    expect(getLocale("zh-HK", blocked)).toBe("zh-CN");
    expect(() => rememberLocale("ja", blocked)).not.toThrow();
  });

  it("stores the language under the published key", () => {
    const settings = new Map<string, string>();
    rememberLocale("zh-CN", () => ({
      setItem: (key, value) => settings.set(key, value),
    }));
    expect(settings.get("trending-language")).toBe("zh-CN");
  });
});
