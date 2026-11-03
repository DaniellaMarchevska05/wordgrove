import { namedSetFixture } from "./fixtures/named-set";
import { db, preferences, addWords, words, progress } from "../lib/db";
import { newConversation, tutorTurn, conversationHistory } from "../lib/tutor";
if (process.argv[2] === "first") {
  addWords(
    [
      {
        term: "nurture",
        translation: "плекати",
        example: "Nurture a garden.",
        part: "verb",
      },
    ],
    "manual",
  );
  const conversation = newConversation(
    "demo",
    preferences(),
    namedSetFixture(db, preferences(), [words()[0].id]),
  );
  await tutorTurn(conversation.id, "I love quiet gardens.");
  console.log(
    JSON.stringify({
      id: conversation.id,
      total: words().length,
      xp: progress().xp,
    }),
  );
} else {
  const id = process.argv[3];
  const history = conversationHistory(id);
  const result = await tutorTurn(id, "What did I say earlier?");
  console.log(
    JSON.stringify({
      history,
      reply: result.reply,
      total: words().length,
      xp: progress().xp,
    }),
  );
}
