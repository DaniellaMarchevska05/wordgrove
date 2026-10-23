import { HttpError } from "./security";
import type { WordInput } from "./validation";
export const demoWords: WordInput[] = [
  {
    term: "serendipity",
    translation: "щаслива випадковість",
    example: "Finding this little bookshop was pure serendipity.",
    part: "noun",
  },
  {
    term: "nurture",
    translation: "плекати",
    example: "Small daily habits nurture lasting confidence.",
    part: "verb",
  },
  {
    term: "resilient",
    translation: "стійкий",
    example: "The resilient seedling grew after the storm.",
    part: "adjective",
  },
  {
    term: "wander",
    translation: "блукати",
    example: "We love to wander through the old town.",
    part: "verb",
  },
  {
    term: "glimpse",
    translation: "короткий погляд",
    example: "I caught a glimpse of the garden through the gate.",
    part: "noun",
  },
  {
    term: "flourish",
    translation: "процвітати",
    example: "With a little practice, your vocabulary will flourish.",
    part: "verb",
  },
];
export function demoExtract(text: string) {
  const selected = demoWords.filter((w) => text.toLowerCase().includes(w.term));
  if (!selected.length)
    throw new HttpError(
      400,
      "Demo knows six sample words only. Use the sample text, enter a word manually, or choose live AI.",
    );
  return selected;
}
