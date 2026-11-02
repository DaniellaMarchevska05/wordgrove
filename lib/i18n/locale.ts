export const locales = ["en", "uk", "es", "fr", "de", "pl", "cs"] as const;
export type Locale = (typeof locales)[number];
export type LocalePreference = Locale | "auto";
export const localeNames: Record<Locale, string> = {
  en: "English",
  uk: "Українська",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
  pl: "Polski",
  cs: "Čeština",
};
export const languageLocales: Record<string, Locale> = {
  English: "en",
  Ukrainian: "uk",
  Spanish: "es",
  French: "fr",
  German: "de",
  Polish: "pl",
  Czech: "cs",
};
export const preferenceKey = "wordgrove-interface-language-v1";
export const confirmedLocaleKey = "wordgrove-confirmed-interface-locale-v1";
export function isLocale(value: unknown): value is Locale {
  return (
    typeof value === "string" && (locales as readonly string[]).includes(value)
  );
}
export function parsePreference(value: unknown): LocalePreference {
  return isLocale(value) ? value : "auto";
}
export function browserLocale(languages: readonly string[]): Locale {
  return (
    languages
      .map((value) => value.toLowerCase().split("-")[0])
      .find(isLocale) ?? "en"
  );
}
