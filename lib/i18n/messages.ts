import type { MessageArgs } from "./parameters";
import {
  diagnosticCodes as codes,
  ownedDiagnostics as diagnostics,
} from "./diagnostics";
import en from "./en.json";
import uk from "./uk.json";
import es from "./es.json";
import fr from "./fr.json";
import de from "./de.json";
import pl from "./pl.json";
import cs from "./cs.json";
import type { Locale } from "./locale";
export type MessageKey = keyof typeof en;
export type Params = Record<string, string | number | MessageRef>;
export type PluralMessage = {
  other: string;
  one?: string;
  few?: string;
  many?: string;
  zero?: string;
  two?: string;
};
export type Catalog = Record<MessageKey, string | PluralMessage>;
export const catalogs = { en, uk, es, fr, de, pl, cs } satisfies Record<
  Locale,
  Catalog
>;
export type MessageRef = {
  kind: "ui-message";
  key: MessageKey;
  params: Params;
};
export type MessageValue = string | MessageRef | Error;
export function message<K extends MessageKey>(
  key: K,
  ...args: MessageArgs<K>
): MessageRef {
  return { kind: "ui-message", key, params: (args[0] ?? {}) as Params };
}
export function translate(
  locale: Locale,
  key: MessageKey,
  params: Params = {},
): string {
  const entry: string | PluralMessage = catalogs[locale][key];
  if (!entry) throw new Error(`Missing interface message: ${locale}/${key}`);
  const text =
    typeof entry === "string"
      ? entry
      : (entry[new Intl.PluralRules(locale).select(Number(params.count))] ??
        entry.other);
  return text.replace(/\{(\w+)\}/g, (_, name: string) => {
    if (!(name in params))
      throw new Error(`Missing interface parameter: ${key}/${name}`);
    return typeof params[name] === "number"
      ? new Intl.NumberFormat(locale).format(params[name])
      : typeof params[name] === "object"
        ? presentMessage(locale, params[name])
        : String(params[name]);
  });
}
export const diagnosticCodes: Readonly<Record<string, MessageKey>> = codes;
export const ownedDiagnostics: Readonly<Record<string, MessageKey>> =
  diagnostics;
export function originalDiagnostic(value: MessageValue): string | null {
  return value instanceof Error ? value.message : null;
}
export function presentMessage(locale: Locale, value: MessageValue): string {
  if (
    typeof value === "object" &&
    "kind" in value &&
    value.kind === "ui-message"
  )
    return translate(locale, value.key, value.params);
  if (value instanceof InterfaceError)
    return translate(locale, value.presentation.key, value.presentation.params);
  const raw = value instanceof Error ? value.message : String(value);
  // Diagnostic mappings are explicit and separate from arbitrary saved text.
  if (value instanceof Error) {
    const code =
      "code" in value && typeof value.code === "string" ? value.code : "";
    const key =
      (Object.hasOwn(diagnosticCodes, code)
        ? diagnosticCodes[code]
        : undefined) ??
      (Object.hasOwn(ownedDiagnostics, raw)
        ? ownedDiagnostics[raw]
        : undefined);
    return key ? translate(locale, key) : translate(locale, "error.unknown");
  }
  return raw;
}
export class InterfaceError extends Error {
  readonly presentation: MessageRef;
  constructor(key: MessageKey, params: Params = {}) {
    super(translate("en", key, params));
    this.presentation = { kind: "ui-message", key, params };
  }
}
export const formatDate = (
  locale: Locale,
  value: number | string | Date,
  options?: Intl.DateTimeFormatOptions,
) => new Intl.DateTimeFormat(locale, options).format(new Date(value));
export const formatNumber = (
  locale: Locale,
  value: number,
  options?: Intl.NumberFormatOptions,
) => new Intl.NumberFormat(locale, options).format(value);

const languageKeys = {
  English: "language.english",
  Ukrainian: "language.ukrainian",
  Spanish: "language.spanish",
  French: "language.french",
  German: "language.german",
  Polish: "language.polish",
  Czech: "language.czech",
} as const;
export const languageMessage = (canonical: string): MessageRef | string => {
  const key = Object.hasOwn(languageKeys, canonical)
    ? languageKeys[canonical as keyof typeof languageKeys]
    : undefined;
  return key ? message(key) : canonical;
};
export const displayLanguage = (locale: Locale, canonical: string): string =>
  presentMessage(locale, languageMessage(canonical));

// Phrases for use inside complete instructional sentences; selector names stay nominative.
const languageInKeys = {
  English: "languageIn.english",
  Ukrainian: "languageIn.ukrainian",
  Spanish: "languageIn.spanish",
  French: "languageIn.french",
  German: "languageIn.german",
  Polish: "languageIn.polish",
  Czech: "languageIn.czech",
} as const;
export const inLanguageMessage = (canonical: string): MessageRef | string =>
  Object.hasOwn(languageInKeys, canonical)
    ? message(languageInKeys[canonical as keyof typeof languageInKeys])
    : canonical;
export const displayInLanguage = (locale: Locale, canonical: string): string =>
  presentMessage(locale, inLanguageMessage(canonical));

const lessonKindKeys: Record<string, MessageKey> = {
  translation: "lesson.kindTranslation",
  match: "lesson.kindMatch",
  use: "lesson.kindUse",
  context: "lesson.kindContext",
  learn: "lesson.kindLearn",
  flashcard: "lesson.kindFlashcard",
  cloze: "lesson.kindCloze",
  order: "lesson.kindOrder",
  grammar: "lesson.kindGrammar",
  listen: "lesson.kindListen",
  shadow: "lesson.kindShadow",
  story: "lesson.kindStory",
};
export const lessonKindMessage = (kind: string): MessageRef | string =>
  Object.hasOwn(lessonKindKeys, kind)
    ? { kind: "ui-message", key: lessonKindKeys[kind], params: {} }
    : kind;
