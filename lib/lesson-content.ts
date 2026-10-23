import { demoWords } from "./demo";
import { answerKey } from "./validation";
import {
  includesTerm,
  validateStep,
  type LessonContent,
  type LessonTarget,
  type StepDefinition,
} from "./lesson-types";
const guides: Record<string, string> = {
  serendipity: "/ˌser.ənˈdɪp.ə.ti/ — stress DIP",
  nurture: "/ˈnɜː.tʃər/ — stress NUR",
  resilient: "/rɪˈzɪl.i.ənt/ — stress ZIL",
  wander: "/ˈwɒn.dər/ — stress WAN",
  glimpse: "/ɡlɪmps/ — one syllable",
  flourish: "/ˈflʌr.ɪʃ/ — stress FLUR",
};
export function freeContent(targets: LessonTarget[]): LessonContent {
  const authored = targets.every(
    (w) =>
      w.learning === "English" &&
      w.native === "Ukrainian" &&
      demoWords.some(
        (d) => d.term === w.term && d.translation === w.translation,
      ),
  );
  const cards = targets.map((w) => ({
    wordId: w.id,
    context:
      w.example && includesTerm(w.example, w.term)
        ? w.example
        : `${w.term} — ${w.translation}`,
    example:
      w.example && includesTerm(w.example, w.term)
        ? w.example
        : `${w.term} — ${w.translation}`,
    pronunciation: authored
      ? guides[w.term]
      : "No authored pronunciation guide for this word. Listen with a matching browser voice, or ask the live tutor.",
    grammar: authored
      ? `Saved word class: ${w.part}. Read how the word is used in the example.`
      : "Saved examples are practice material, not verified grammar advice. Live tutor feedback is optional.",
  }));
  return {
    title: authored ? "Small discoveries" : "Your words in context",
    dialogue: authored
      ? "Mira: Shall we wander through the old town?\nOleh: Yes! I caught a glimpse of a garden there. Its resilient plants survived the winter.\nMira: Someone must nurture them carefully.\nOleh: They will flourish this spring. Finding this place was pure serendipity."
      : cards.map((c) => c.context).join("\n\n"),
    cards,
    story: authored
      ? "On a rainy afternoon, Lena decided to wander beyond her usual street. A glimpse of bright leaves drew her into a tiny courtyard. The gardener explained that resilient plants still need someone to nurture them. With patient care, even a neglected garden can flourish. Lena called their meeting serendipity, and returned the next week to help."
      : cards.map((c) => c.example).join(" "),
    source: authored ? "authored" : "saved-examples",
  };
}
export function buildSteps(
  targets: LessonTarget[],
  content: LessonContent,
  recognized: Set<string>,
  returning: Set<string> = new Set(),
  cold: Map<string, string> = new Map(),
  production: Set<string> = new Set(),
): StepDefinition[] {
  const steps: StepDefinition[] = [];
  // Cold retrieval precedes teaching. Later retrieval is explicitly assisted by that teaching.
  for (const w of targets.filter(
    (w) => returning.has(w.id) && (cold.get(w.id) || "recall") === "recall",
  ))
    steps.push({
      kind: "translation",
      wordId: w.id,
      title: "Recall first",
      prompt: `Write the ${w.learning} word for: ${w.translation}`,
      expected: w.term,
      hint: w.term,
      skill: "recall",
    });
  for (const w of targets.filter(
    (w) =>
      returning.has(w.id) &&
      cold.get(w.id) === "recognition" &&
      !recognized.has(w.id),
  )) {
    const options = [
      w.translation,
      ...targets.filter((t) => t.id !== w.id).map((t) => t.translation),
    ].filter(
      (s, i, a) => a.findIndex((v) => answerKey(v) === answerKey(s)) === i,
    );
    if (options.length > 1)
      steps.push({
        kind: "match",
        wordId: w.id,
        title: "Recognize first",
        prompt: w.term,
        options: options.reverse(),
        expected: w.translation,
        skill: "recognition",
      });
  }
  for (const w of targets.filter(
    (w) => returning.has(w.id) && cold.get(w.id) === "use",
  ))
    steps.push({
      kind: "use",
      wordId: w.id,
      title: "Use it first",
      prompt: `Write a sentence using “${w.term}” and at least two other words.`,
      skill: "use",
    });
  steps.push({
    kind: "context",
    title:
      content.source === "saved-examples"
        ? "Saved excerpts"
        : "Read the context",
    prompt: "Read the exchange. You’ll practise these words next.",
    text: content.dialogue,
  });
  for (const w of targets) {
    const card = content.cards.find((c) => c.wordId === w.id)!;
    steps.push({
      kind: "learn",
      wordId: w.id,
      title: w.term,
      prompt: `${w.translation}\n${card.pronunciation}`,
      text: `${card.example}\n\n${card.grammar}`,
    });
    const options = [
      w.translation,
      ...targets.filter((t) => t.id !== w.id).map((t) => t.translation),
    ].filter(
      (s, i, a) => a.findIndex((v) => answerKey(v) === answerKey(s)) === i,
    );
    if (!recognized.has(w.id) && options.length > 1)
      steps.push({
        kind: "match",
        wordId: w.id,
        title: "Match the meaning",
        prompt: w.term,
        options: options.slice(0, 4).reverse(),
        expected: w.translation,
        skill: "recognition",
      });
    if (!production.has(w.id))
      steps.push({
        kind: "flashcard",
        wordId: w.id,
        title: "Turn the card",
        prompt: w.term,
        expected: w.translation,
      });
    const example = card.example;
    const index = example
      .toLocaleLowerCase()
      .indexOf(w.term.toLocaleLowerCase());
    let cloze: StepDefinition | undefined;
    if (index >= 0 && !example.includes("____")) {
      const expected = example.slice(index, index + w.term.length);
      const candidate: StepDefinition = {
        kind: "cloze",
        wordId: w.id,
        title: "Complete the example",
        prompt:
          example.slice(0, index) +
          "____" +
          example.slice(index + w.term.length),
        expected,
        hint: w.term,
        skill: "recall",
        sourceSpan: { text: example, start: index, end: index + w.term.length },
      };
      try {
        validateStep(candidate, targets);
        cloze = candidate;
      } catch {
        /* Ambiguous sources stay usable as supported translation practice. */
      }
    }
    steps.push(
      cloze || {
        kind: "translation",
        wordId: w.id,
        title: "Try the word",
        prompt: `Write the ${w.learning} word for: ${w.translation}`,
        expected: w.term,
        hint: w.term,
        skill: "recall",
      },
    );
  }
  const first = targets[0],
    card = content.cards.find((c) => c.wordId === first.id)!;
  const tokens = card.example.split(/\s+/).filter(Boolean);
  if (
    (content.source !== "saved-examples" || !!first.example.trim()) &&
    tokens.length >= 3 &&
    tokens.length <= 24 &&
    includesTerm(card.example, first.term)
  )
    steps.push({
      kind: "order",
      wordId: first.id,
      title: "Build the sentence",
      prompt: "Put the saved example in order.",
      text: card.example,
      expected: card.example,
      tokens: [...tokens].reverse(),
    });
  if (content.source === "authored")
    steps.push({
      kind: "grammar",
      wordId: first.id,
      title: "A small grammar pattern",
      prompt: "Choose the sentence with subject–verb agreement.",
      options: [
        "Small daily habits nurture confidence.",
        "Small daily habits nurtures confidence.",
      ],
      expected: "Small daily habits nurture confidence.",
      text: "Habits is a plural subject. In the present simple, use the base verb nurture rather than nurtures.",
    });
  if (content.source === "live" && content.grammarTask) {
    const g = content.grammarTask;
    steps.push({
      kind: "grammar",
      wordId: first.id,
      title: "Grammar · model advice",
      prompt: g.question,
      options: g.options,
      expected: g.answer,
      text: g.explanation,
    });
  }
  steps.push({
    kind: "listen",
    wordId: first.id,
    title: "Listen, then read",
    prompt: "Listen to the dialogue again, or read along.",
    text: content.dialogue,
  });
  steps.push({
    kind: "shadow",
    wordId: first.id,
    title: "Try the sentence aloud",
    prompt:
      "Say the sentence aloud, then type it here or open Speak for a browser transcript. This is practice, not pronunciation grading.",
    text: card.example,
  });
  steps.push({
    kind: "story",
    title:
      content.source === "saved-examples"
        ? "Read your saved excerpts"
        : "A short reading",
    prompt:
      content.source === "live"
        ? "Read the generated story."
        : content.source === "authored"
          ? "Read this authored sample story in a different context."
          : "These are your saved examples, assembled for reading. No story or grammar was invented by AI.",
    text: content.story,
  });
  for (const w of targets.filter((w) => cold.get(w.id) !== "use"))
    steps.push({
      kind: "use",
      wordId: w.id,
      title: "Make it yours",
      prompt: `Write a sentence using “${w.term}” and at least two other words.`,
      skill: "use",
    });
  return steps;
}
