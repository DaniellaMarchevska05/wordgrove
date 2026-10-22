import { z, ZodError } from "zod";
import { guard, boundedBody, jsonBody, HttpError } from "@/lib/security";
import {
  db,
  addWords,
  deleteWord,
  preferences,
  progress,
  setPreferences,
  startPractice,
  submitPractice,
  updateWord,
  usageList,
  words,
} from "@/lib/db";
import {
  companionState,
  outfits,
  selectOutfit,
  startExpression,
  submitExpression,
} from "@/lib/companion";
import {
  extractionSchema,
  preferencesSchema,
  ratingSchema,
  wordSchema,
} from "@/lib/validation";
import { demoExtract, demoWords } from "@/lib/demo";
import { extractWords, transcribe } from "@/lib/ai";
import { validateMedia } from "@/lib/media";
import {
  conversationHistory,
  conversations,
  newConversation,
  tutorTurn,
} from "@/lib/tutor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const id = z.string().uuid();
// Each operation validates its own strict schema; clients cannot submit a correctness flag.
let extractionBusy = false;
function reply(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}
async function handle(request: Request, mutation: boolean) {
  try {
    guard(request, mutation);
    const path = new URL(request.url).pathname.split("/").at(-1);
    if (!mutation) {
      if (path === "state")
        return reply({
          words: words(),
          progress: progress(),
          companion: companionState(db, preferences()),
          preferences: preferences(),
          liveConfigured: Boolean(process.env.OPENAI_API_KEY),
          usage: usageList(),
          conversations: conversations(),
        });
      if (path === "conversation")
        return reply({
          messages: conversationHistory(
            id.parse(new URL(request.url).searchParams.get("id")),
          ),
        });
      throw new HttpError(404, "Route not found.");
    }
    if (path === "extract") {
      if (extractionBusy)
        throw new HttpError(429, "An import is already running. Please wait.");
      extractionBusy = true;
      try {
        let text = "",
          mode: "demo" | "live" = "live",
          image: Buffer | undefined;
        if (
          request.headers.get("content-type")?.startsWith("multipart/form-data")
        ) {
          const bytes = await boundedBody(request, 5 * 1024 * 1024 + 16 * 1024);
          const parsed = await new Request("http://127.0.0.1", {
            method: "POST",
            headers: { "content-type": request.headers.get("content-type")! },
            body: bytes,
          }).formData();
          const entries = [...parsed.entries()];
          if (
            entries.length !== 1 ||
            entries[0][0] !== "file" ||
            !(entries[0][1] instanceof File)
          )
            throw new HttpError(400, "Upload exactly one file.");
          const media = await validateMedia(entries[0][1]);
          if (media.kind === "image") image = media.buffer;
          else text = await transcribe(media.buffer, media.mime);
        } else {
          const body = z
            .object({
              text: z.string().trim().min(1).max(12000),
              mode: z.enum(["demo", "live"]),
            })
            .strict()
            .parse(await jsonBody(request));
          text = body.text;
          mode = body.mode;
        }
        const p = preferences();
        if (
          mode === "demo" &&
          (p.learning !== "English" || p.native !== "Ukrainian")
        )
          throw new HttpError(
            400,
            "The free sample is English → Ukrainian. Switch preferences to this pair or use manual entry/live AI.",
          );
        const result =
          mode === "demo"
            ? demoExtract(text)
            : await extractWords(text, p, image);
        return reply({
          words: extractionSchema.parse({ words: result }).words,
          mode,
          preferences: p,
          source: mode === "demo" ? "demo" : "live",
        });
      } finally {
        extractionBusy = false;
      }
    }
    const body = await jsonBody(request);
    if (path === "outfit") {
      const v = z
        .object({ outfit: z.enum(outfits) })
        .strict()
        .parse(body);
      return reply(selectOutfit(db, preferences(), v.outfit));
    }
    if (path === "expression-start") {
      const v = z.object({ wordId: id }).strict().parse(body);
      return reply(startExpression(db, preferences(), v.wordId));
    }
    if (path === "expression-answer") {
      const v = z
        .object({
          id,
          sentence: z.string().trim().min(1).max(2000),
          source: z.enum(["typed", "browser"]),
        })
        .strict()
        .parse(body);
      return reply(
        submitExpression(db, preferences(), v.id, v.sentence, v.source),
      );
    }
    if (path === "preferences") {
      const p = preferencesSchema.parse(body);
      setPreferences(p);
      return reply({ ok: true });
    }
    if (path === "save") {
      const v = z
        .object({
          words: z.array(wordSchema).min(1).max(20),
          source: z.enum(["manual", "demo", "live"]),
          preferences: preferencesSchema,
        })
        .strict()
        .parse(body);
      if (
        v.source === "demo" &&
        (v.preferences.learning !== "English" ||
          v.preferences.native !== "Ukrainian")
      )
        throw new HttpError(400, "Demo words use English → Ukrainian only.");
      return reply(addWords(v.words, v.source, v.preferences));
    }
    if (path === "demo") {
      z.object({}).strict().parse(body);
      setPreferences({ learning: "English", native: "Ukrainian" });
      return reply(
        addWords(demoWords, "demo", {
          learning: "English",
          native: "Ukrainian",
        }),
      );
    }
    if (path === "edit") {
      const v = z
        .object({ id, ...wordSchema.shape })
        .strict()
        .parse(body);
      updateWord(v.id, v);
      return reply({ ok: true });
    }
    if (path === "delete") {
      const v = z.object({ id }).strict().parse(body);
      deleteWord(v.id);
      return reply({ ok: true });
    }
    if (path === "practice") {
      const v = z
        .object({ kind: z.enum(["review", "quiz"]) })
        .strict()
        .parse(body);
      return reply(startPractice(v.kind));
    }
    if (path === "answer") {
      const v = z
        .object({
          sessionId: id,
          itemId: id,
          answer: z.string().trim().max(300),
          rating: ratingSchema,
        })
        .strict()
        .parse(body);
      return reply(submitPractice(v.sessionId, v.itemId, v.answer, v.rating));
    }
    if (path === "new-conversation") {
      const v = z
        .object({ mode: z.enum(["demo", "live"]) })
        .strict()
        .parse(body);
      return reply(newConversation(v.mode));
    }
    if (path === "tutor") {
      const v = z
        .object({ id, text: z.string().trim().min(1).max(2000) })
        .strict()
        .parse(body);
      return reply(await tutorTurn(v.id, v.text));
    }
    throw new HttpError(404, "Route not found.");
  } catch (error) {
    if (error instanceof HttpError)
      return reply({ error: error.message }, error.status);
    if (error instanceof ZodError)
      return reply(
        {
          error:
            "Check your input. " +
            error.issues
              .map((i) => `${i.path.join(".")}: ${i.message}`)
              .slice(0, 3)
              .join("; "),
        },
        400,
      );
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "SQLITE_CONSTRAINT_UNIQUE"
    )
      return reply(
        { error: "This word already exists for these languages." },
        409,
      );
    // Provider errors can contain raw prompts or credentials; never return/log the original error.
    return reply(
      {
        error:
          "The request could not finish. Your saved words are safe. Check the file, API key/model and billing if using live AI, then try again. No demo output was substituted.",
      },
      502,
    );
  }
}
export const GET = (request: Request) => handle(request, false);
export const POST = (request: Request) => handle(request, true);
