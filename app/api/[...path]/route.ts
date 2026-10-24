import { startSet } from "@/lib/set-lessons";
import {
  activeSet,
  readSet,
  submitSetItem,
  continueSet,
  setPreparation,
  definitionManifest,
  previewDefinitions,
  submitSetWorksheet,
} from "@/lib/set-store";
import { setAnswerSchema } from "@/lib/set-types";
import {
  audioPrompt,
  coachRecording,
  coachingHistory,
} from "@/lib/audio-coaching";
import { validatePdf } from "@/lib/pdf";
import { startLesson } from "@/lib/lessons";
import {
  preparationRequest,
  recoverPaidJobs,
  activeLesson,
  readLesson,
  submitLessonStep,
  exposeLessonStep,
  pauseLesson,
  abandonLesson,
  skillProgress,
} from "@/lib/lesson-store";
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
      if (path === "set-lesson") {
        const p = preferences(),
          requested = new URL(request.url).searchParams.get("id"),
          value = requested ? id.parse(requested) : activeSet(db, p)?.id;
        return reply(value ? readSet(db, value, p) : null);
      }
      if (path === "lesson") {
        const p = preferences(),
          requested = new URL(request.url).searchParams.get("id");
        const lessonId = requested
          ? id.parse(requested)
          : activeLesson(db, p)?.id;
        return reply(lessonId ? readLesson(db, lessonId, p) : null);
      }
      if (path === "coaching") return reply(coachingHistory(db, preferences()));
      if (path === "skills") return reply(skillProgress(db, preferences()));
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
    if (path === "audio-coach") {
      const pair = preferences();
      const bytes = await boundedBody(request, 2 * 1024 * 1024 + 16384);
      const parsed = await new Request("http://127.0.0.1", {
        method: "POST",
        headers: { "content-type": request.headers.get("content-type") || "" },
        body: bytes,
      }).formData();
      const entries = [...parsed.entries()];
      if (
        entries.length !== 3 ||
        entries.filter(([key]) => key === "file").length !== 1 ||
        entries.filter(([key]) => key === "promptId").length !== 1 ||
        entries.filter(([key]) => key === "consent").length !== 1 ||
        !(parsed.get("file") instanceof File) ||
        parsed.get("consent") !== "true"
      )
        throw new HttpError(
          400,
          "Send one WAV/MP3, its prompt ID and explicit paid consent.",
        );
      return reply(
        await coachRecording(
          db,
          pair,
          id.parse(parsed.get("promptId")),
          parsed.get("file") as File,
          true,
        ),
      );
    }
    if (path === "extract") {
      if (extractionBusy)
        throw new HttpError(429, "An import is already running. Please wait.");
      extractionBusy = true;
      const p = preferences();
      try {
        let text = "",
          mode: "demo" | "live" = "live",
          image: Buffer | undefined,
          pdf: Buffer | undefined;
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
          if (entries[0][1].type === "application/pdf") {
            const validated = await validatePdf(entries[0][1]);
            pdf = validated.buffer;
            text = validated.info.text;
          } else {
            const media = await validateMedia(entries[0][1]);
            if (media.kind === "image") image = media.buffer;
            else text = await transcribe(media.buffer, media.mime);
          }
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
            : await extractWords(text, p, image, pdf);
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
    if (path === "coaching-status") {
      z.object({}).strict().parse(body);
      recoverPaidJobs(db);
      return reply(coachingHistory(db, preferences()));
    }
    if (path === "audio-prompt") {
      const v = z.object({ wordId: id }).strict().parse(body);
      return reply(audioPrompt(db, preferences(), v.wordId));
    }
    if (path === "set-definitions") {
      const v = z
        .object({ wordIds: z.array(id).min(1).max(20) })
        .strict()
        .parse(body);
      return reply(previewDefinitions(db, preferences(), v.wordIds));
    }
    if (path === "set-worksheet") {
      const v = z
        .object({
          lessonId: id,
          stageId: id,
          rows: z
            .array(
              z
                .object({
                  itemId: id,
                  answer: z
                    .object({
                      kind: z.literal("text"),
                      text: z.string().min(1).max(300),
                    })
                    .strict(),
                })
                .strict(),
            )
            .min(1)
            .max(20),
        })
        .strict()
        .parse(body);
      return reply(
        submitSetWorksheet(db, v.lessonId, v.stageId, preferences(), v.rows),
      );
    }
    if (path === "set-start") {
      const v = z
          .object({
            requestId: id,
            mode: z.enum(["free", "live"]),
            wordIds: z.array(id).min(1).max(20),
            name: z.string().trim().max(80).default(""),
            manualDefinitions: z
              .array(
                z
                  .object({
                    wordId: id,
                    generation: z.number().int().nonnegative(),
                    revision: z.number().int().nonnegative(),
                    definition: z.string().trim().min(8).max(180),
                  })
                  .strict(),
              )
              .max(20)
              .optional(),
          })
          .strict()
          .parse(body),
        p = preferences();
      return reply(
        await startSet(
          v.requestId,
          v.mode,
          p,
          v.wordIds,
          v.name,
          v.manualDefinitions ?? [],
        ),
      );
    }
    if (path === "set-item") {
      const v = z
        .object({
          lessonId: id,
          stageId: id,
          itemId: id,
          answer: setAnswerSchema,
        })
        .strict()
        .parse(body);
      readSet(db, v.lessonId, preferences());
      const item = db
        .prepare(
          "SELECT definition FROM lesson_steps WHERE id=? AND lesson_id=?",
        )
        .get(v.itemId, v.lessonId) as { definition: string } | undefined;
      if (
        definitionManifest(db, v.lessonId).matching_contract ===
          "definitions-v1" &&
        item &&
        JSON.parse(item.definition).kind === "gap"
      )
        throw new HttpError(409, "Check the whole worksheet together.");
      return reply(
        submitSetItem(
          db,
          v.lessonId,
          v.stageId,
          v.itemId,
          preferences(),
          v.answer,
        ),
      );
    }
    if (path === "set-next") {
      const v = z
        .object({
          lessonId: id,
          stageId: id,
          answer: setAnswerSchema.optional(),
        })
        .strict()
        .parse(body);
      return reply(
        continueSet(db, v.lessonId, v.stageId, preferences(), v.answer),
      );
    }
    if (path === "set-state") {
      const v = z
          .object({
            lessonId: id,
            action: z.enum(["pause", "resume", "abandon", "read"]),
          })
          .strict()
          .parse(body),
        p = preferences();
      readSet(db, v.lessonId, p);
      recoverPaidJobs(db);
      if (v.action === "abandon") abandonLesson(db, v.lessonId, p);
      else if (v.action !== "read")
        pauseLesson(db, v.lessonId, p, v.action === "pause");
      return reply(readSet(db, v.lessonId, p));
    }
    if (path === "set-prepare") {
      const v = z.object({ lessonId: id }).strict().parse(body),
        p = preferences(),
        saved = setPreparation(db, v.lessonId, p);
      return reply(
        await startSet(
          saved.requestId,
          saved.mode,
          p,
          saved.wordIds,
          saved.name,
          saved.manualDefinitions,
        ),
      );
    }
    if (path === "lesson-prepare") {
      const v = z.object({ lessonId: id }).strict().parse(body),
        pair = preferences();
      const saved = preparationRequest(db, v.lessonId, pair);
      return reply(await startLesson(saved.requestId, saved.mode, pair));
    }
    if (path === "lesson-start") {
      const v = z
        .object({ requestId: id, mode: z.enum(["free", "live"]) })
        .strict()
        .parse(body);
      const pair = preferences();
      return reply(await startLesson(v.requestId, v.mode, pair));
    }
    if (path === "lesson-answer") {
      const v = z
        .object({ lessonId: id, stepId: id, answer: z.string().max(2000) })
        .strict()
        .parse(body);
      return reply(
        submitLessonStep(db, v.lessonId, v.stepId, preferences(), v.answer),
      );
    }
    if (path === "lesson-expose") {
      const v = z
        .object({ lessonId: id, stepId: id, kind: z.enum(["hint", "reveal"]) })
        .strict()
        .parse(body);
      return reply(
        exposeLessonStep(db, v.lessonId, v.stepId, preferences(), v.kind),
      );
    }
    if (path === "lesson-state") {
      const v = z
          .object({
            lessonId: id,
            action: z.enum(["pause", "resume", "abandon", "read"]),
          })
          .strict()
          .parse(body),
        p = preferences();
      readLesson(db, v.lessonId, p);
      recoverPaidJobs(db);
      if (v.action === "abandon") abandonLesson(db, v.lessonId, p);
      else if (v.action !== "read")
        pauseLesson(db, v.lessonId, p, v.action === "pause");
      return reply(readLesson(db, v.lessonId, p));
    }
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
        .object({
          id,
          text: z.string().trim().min(1).max(2000),
          focusWordId: id.optional(),
          setId: id.optional(),
        })
        .strict()
        .parse(body);
      return reply(await tutorTurn(v.id, v.text, v.focusWordId, v.setId));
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
