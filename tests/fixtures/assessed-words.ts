import type { WordInput } from "../../lib/validation";
// Explicit adapter for known-valid historical provider fixtures. Runtime live
// responses must supply their own assessment and pass semantic validation.
export const unchangedFixture = (words: WordInput[]) =>
  words.map((w) => ({
    ...w,
    spelling: {
      originalTerm: w.term,
      suggestedTerm: w.term,
      status: "unchanged" as const,
      reason: "This test fixture preserves the supplied surface form.",
    },
  }));
