import type { AssessedWord } from "../../lib/import-review";
// Provider STUB expectations grounded in the user-supplied image, not output
// observed from a credentialed model. Valid feminine forms stay unchanged.
export const czAssessment: AssessedWord[] = [
  {
    term: "čilý",
    translation: "lively",
    example: "Můj dědeček je stále čilý.",
    part: "adjective",
    spelling: {
      originalTerm: "cílý",
      suggestedTerm: "čilý",
      status: "corrected",
      reason:
        "The lively adjective appears misspelled; review the suggested diacritics.",
    },
  },
  {
    term: "uvolněný",
    translation: "relaxed",
    example: "Po práci jsem uvolněný.",
    part: "adjective",
    spelling: {
      originalTerm: "uvoln ný",
      suggestedTerm: "uvolněný",
      status: "corrected",
      reason:
        "A letter appears missing in the source; this is a proposed spelling repair.",
    },
  },
  ...[
    {
      term: "laskavá",
      translation: "kind",
      example: "Moje sestra je laskavá.",
    },
    { term: "skvělá", translation: "great", example: "Ta kniha je skvělá." },
  ].map((w) => ({
    ...w,
    part: "adjective",
    spelling: {
      originalTerm: w.term,
      suggestedTerm: w.term,
      status: "unchanged" as const,
      reason: "Preserve this valid feminine surface form.",
    },
  })),
  {
    term: "nejas?",
    translation: "",
    example: "",
    part: "word",
    spelling: {
      originalTerm: "nejas?",
      suggestedTerm: null,
      status: "uncertain",
      reason:
        "The source is unclear. Check the word and intended meaning manually.",
    },
  },
];
