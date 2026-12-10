import { z } from "zod";
import { isValidName, isValidOwner } from "../repo-coordinate.ts";

export const CATALOG_PATH = "/data/catalog.json";
export const MAX_PUBLIC_REPOS = 30;
export const MAX_CATALOG_BYTES = 4 * 1024 * 1024;
export const locales = ["zh-CN", "ja", "en"] as const;
export type Locale = (typeof locales)[number];

const japanCalendar = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function japanDate(date: Date): string {
  const parts = Object.fromEntries(
    japanCalendar.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return [parts.year.padStart(4, "0"), parts.month, parts.day].join("-");
}

const codePoints = (text: string) => Array.from(text).length;
const text = (limit: number) =>
  z.string().refine((value) => value.length > 0 && codePoints(value) <= limit);
const paragraphLength = (paragraphs: string[]) =>
  paragraphs.reduce((length, paragraph) => length + codePoints(paragraph), 0);

export const textsSchema = z.strictObject({
  description: text(1_000).nullable(),
  paragraphs: z
    .array(text(1_200))
    .max(20)
    .refine((paragraphs) => paragraphLength(paragraphs) <= 1_600),
});

const translationsSchema = z.record(z.enum(locales), textsSchema.nullable());

const repoSchema = z
  .strictObject({
    owner: z.string().refine(isValidOwner),
    name: z.string().refine(isValidName),
    language: text(80).nullable(),
    stars: z.int().nonnegative(),
    starsToday: z.int().nonnegative(),
    readmeStatus: z.enum(["available", "missing", "unavailable"]),
    original: textsSchema,
    translations: translationsSchema,
    translationRevision: z.int().positive(),
  })
  .refine(
    ({ readmeStatus, original, translations }) =>
      (readmeStatus === "available") === original.paragraphs.length > 0 &&
      paragraphLength(original.paragraphs) <= 400 &&
      Object.values(translations).every(
        (translation) =>
          translation === null ||
          ((translation.description === null) ===
            (original.description === null) &&
            translation.paragraphs.length === original.paragraphs.length),
      ),
  );

const editionSchema = z
  .strictObject({
    date: z.iso.date(),
    fetchedAt: z.iso.datetime(),
    repos: z.array(repoSchema).min(1).max(MAX_PUBLIC_REPOS),
  })
  .refine(({ date, fetchedAt }) => japanDate(new Date(fetchedAt)) === date)
  .refine(
    ({ repos }) =>
      new Set(repos.map(({ owner, name }) => `${owner}/${name}`.toLowerCase()))
        .size === repos.length,
  );

const catalogSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    editions: z.array(editionSchema).min(1).max(2),
  })
  .refine(
    ({ editions }) =>
      editions.length === 1 || editions[0].date > editions[1].date,
  );

export type Texts = z.infer<typeof textsSchema>;
export type PublicRepo = z.infer<typeof repoSchema>;
export type Edition = z.infer<typeof editionSchema>;
export type Catalog = z.infer<typeof catalogSchema>;

export function parseCatalog(bytes: Uint8Array): Catalog {
  if (bytes.length > MAX_CATALOG_BYTES)
    throw new Error("Catalog exceeds 4 MiB");
  const json: unknown = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(bytes),
  );
  return catalogSchema.parse(json);
}
