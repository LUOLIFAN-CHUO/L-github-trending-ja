import { locales } from "./catalog.ts";
import type { Locale } from "./catalog.ts";

const STORAGE_KEY = "trending-language";

export function isLocale(value: unknown): value is Locale {
  return locales.some((locale) => locale === value);
}

export function browserLocale(language: string): Locale {
  const primary = language.toLowerCase().split("-")[0];
  if (primary === "zh") return "zh-CN";
  return primary === "ja" ? "ja" : "en";
}

export function getLocale(
  language: string,
  getStorage: () => Pick<Storage, "getItem"> = () => localStorage,
): Locale {
  try {
    const saved = getStorage().getItem(STORAGE_KEY);
    if (isLocale(saved)) return saved;
  } catch {
    // 保存領域を使えないブラウザでは、現在のブラウザ言語を使う。
  }
  return browserLocale(language);
}

export function rememberLocale(
  locale: Locale,
  getStorage: () => Pick<Storage, "setItem"> = () => localStorage,
): void {
  try {
    getStorage().setItem(STORAGE_KEY, locale);
  } catch {
    // 現在の画面での切り替えは維持する。
  }
}
