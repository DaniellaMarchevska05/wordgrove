import { test } from "node:test";
import assert from "node:assert/strict";
import { locales, parsePreference, browserLocale } from "../lib/i18n/locale";
import {
  catalogs,
  translate,
  message,
  presentMessage,
  originalDiagnostic,
  displayLanguage,
  lessonKindMessage,
  formatDate,
  formatNumber,
} from "../lib/i18n/messages";
import { ApiError } from "../app/ui/types";

test("all locales preserve exact catalog shape, placeholders and plural categories", () => {
  const keys = Object.keys(catalogs.en).sort();
  const placeholders = (s: string) =>
    [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
  for (const locale of locales) {
    assert.deepEqual(Object.keys(catalogs[locale]).sort(), keys);
    for (const key of keys) {
      const source = (catalogs.en as any)[key],
        entry = (catalogs[locale] as any)[key];
      assert.equal(typeof entry, typeof source);
      const expected = placeholders(
        typeof source === "string" ? source : source.other,
      );
      if (typeof entry !== "string")
        assert.deepEqual(
          Object.keys(entry).sort(),
          new Intl.PluralRules(locale)
            .resolvedOptions()
            .pluralCategories.sort(),
        );
      for (const text of typeof entry === "string"
        ? [entry]
        : Object.values(entry))
        assert.deepEqual(placeholders(text as string), expected);
    }
  }
});
test("presentation preserves original API authority and never interprets saved text or inherited keys", () => {
  const error = new ApiError(
    "This set is empty. Add words before talking.",
    409,
    "TALK_CONTEXT_INVALID",
  );
  const original = error.message;
  assert.notEqual(presentMessage("uk", error), original);
  assert.equal(error.status, 409);
  assert.equal(error.code, "TALK_CONTEXT_INVALID");
  assert.equal(error.message, original);
  assert.equal(originalDiagnostic(error), original);
  assert.ok(error instanceof ApiError);
  assert.equal(presentMessage("uk", original), original);
  for (const key of ["constructor", "toString", "__proto__"]) {
    assert.equal(
      presentMessage("uk", new ApiError(key, 500, key)),
      translate("uk", "error.unknown"),
    );
    assert.equal(displayLanguage("uk", key), key);
    assert.equal(lessonKindMessage(key), key);
  }
  const saved = "<script>saved text {count}</script>";
  assert.equal(
    translate("uk", "talk.replyAnnouncement", { reply: saved }),
    catalogs.uk["talk.replyAnnouncement"].replace("{reply}", saved),
  );
});
test("message references rerender in current locale and Intl uses the chosen display locale", () => {
  const ref = message("talk.contextCount", { count: 22 });
  for (const locale of locales) {
    const entry = catalogs[locale]["talk.contextCount"] as Record<
      string,
      string
    >;
    assert.equal(
      presentMessage(locale, ref),
      entry[new Intl.PluralRules(locale).select(22)].replace(
        "{count}",
        new Intl.NumberFormat(locale).format(22),
      ),
    );
    assert.equal(
      formatNumber(locale, 12345.6),
      new Intl.NumberFormat(locale).format(12345.6),
    );
    assert.equal(
      formatDate(locale, "2026-10-30T00:00:00Z", { timeZone: "UTC" }),
      new Intl.DateTimeFormat(locale, { timeZone: "UTC" }).format(
        new Date("2026-10-30T00:00:00Z"),
      ),
    );
  }
});
test("device preference safely rejects corrupt values and bootstrap respects supported browser locales", () => {
  for (const value of [
    null,
    undefined,
    "{broken",
    "toString",
    "xx",
    "UK",
    {},
    42,
  ])
    assert.equal(parsePreference(value), "auto");
  for (const locale of locales) assert.equal(parsePreference(locale), locale);
  assert.equal(browserLocale(["zz", "uk-UA", "de-DE"]), "uk");
  assert.equal(browserLocale(["zz"]), "en");
});

test("context language phrases cover all49 pairs without changing nominative labels", async () => {
  const { displayInLanguage } = await import("../lib/i18n/messages");
  const canonical = [
    "English",
    "Ukrainian",
    "Spanish",
    "French",
    "German",
    "Polish",
    "Czech",
  ];
  const expected = {
    en: [
      "in English",
      "in Ukrainian",
      "in Spanish",
      "in French",
      "in German",
      "in Polish",
      "in Czech",
    ],
    uk: [
      "англійською",
      "українською",
      "іспанською",
      "французькою",
      "німецькою",
      "польською",
      "чеською",
    ],
    es: [
      "en inglés",
      "en ucraniano",
      "en español",
      "en francés",
      "en alemán",
      "en polaco",
      "en checo",
    ],
    fr: [
      "en anglais",
      "en ukrainien",
      "en espagnol",
      "en français",
      "en allemand",
      "en polonais",
      "en tchèque",
    ],
    de: [
      "auf Englisch",
      "auf Ukrainisch",
      "auf Spanisch",
      "auf Französisch",
      "auf Deutsch",
      "auf Polnisch",
      "auf Tschechisch",
    ],
    pl: [
      "po angielsku",
      "po ukraińsku",
      "po hiszpańsku",
      "po francusku",
      "po niemiecku",
      "po polsku",
      "po czesku",
    ],
    cs: [
      "anglicky",
      "ukrajinsky",
      "španělsky",
      "francouzsky",
      "německy",
      "polsky",
      "česky",
    ],
  };
  for (const locale of locales)
    canonical.forEach((name, i) => {
      const before = displayLanguage(locale, name);
      assert.equal(displayInLanguage(locale, name), expected[locale][i]);
      assert.equal(displayLanguage(locale, name), before);
    });
  assert.equal(displayLanguage("uk", "Ukrainian"), "Українська");
  assert.equal(displayLanguage("uk", "English"), "Англійська");
  for (const unknown of ["constructor", "toString", "Unknown"])
    assert.equal(displayInLanguage("uk", unknown), unknown);
  const inLanguage = displayInLanguage("uk", "Ukrainian");
  assert.equal(
    translate("uk", "practice.recallTranslation", { inLanguage }),
    "Пригадайте переклад українською, по одному слову за раз.",
  );
  assert.equal(
    translate("uk", "practice.recallMeaning", { inLanguage }),
    "Пригадайте значення українською, по одному слову за раз.",
  );
  assert.equal(
    translate("uk", "practice.meaningCue", { inLanguage }),
    "Пригадайте збережене значення українською",
  );
  assert.equal(
    translate("uk", "practice.translationCue", { inLanguage }),
    "Перекладіть українською",
  );
  assert.equal(
    translate("uk", "practice.typeIn", { inLanguage }),
    "Введіть українською",
  );
  assert.equal(
    translate("uk", "lesson.definitionLanguage", { inLanguage }),
    "Визначення українською",
  );
});
