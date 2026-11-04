import { callRuntime } from "@/lib/realtime-calls";
import {
  CallError,
  callCaps,
  callStatus,
  activeCallStatus,
} from "@/lib/realtime-call-store";
import {
  reserveNamedLesson,
  namedLessonContext,
  NamedLessonNotReserved,
  preOwnerFailure,
} from "@/lib/named-lessons";
import { LearningContextError, ownedLearningSet } from "@/lib/learning-context";
import { generateVoice } from "@/lib/reply-voice";
import { voiceOwner, voiceStatus, validAudio } from "@/lib/reply-voice-store";
import { TalkContextError } from "@/lib/tutor-vocabulary";
import {
  listVocabularySets,
  readVocabularySet,
  readVocabularyMutation,
  mutateVocabularySet,
  vocabularyMutation,
  saveWordsToVocabularySet,
} from "@/lib/vocabulary-sets";
import {
  manualMeaningRequest,
  readManualMeaning,
} from "@/lib/manual-meaning-store";
import { suggestManualMeaning } from "@/lib/manual-meanings";
import { ImportFailure } from "@/lib/import-errors";
import {
  generateExample,
  readExample,
  applyExample,
} from "@/lib/word-examples";
import { captureLevel, setProfileLevel } from "@/lib/level-store";
import { levelSchema } from "@/lib/learning-level";
import {
  profiles,
  currentProfile,
  registerProfile,
  switchProfile,
  assertProfile,
  ProfileChangedError,
  createProfile,
} from "@/lib/profiles";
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
import { preferencesSchema, ratingSchema, wordSchema } from "@/lib/validation";
import { demoWords } from "@/lib/demo";
import { extractWords } from "@/lib/ai";
import { validateMedia } from "@/lib/media";
import {
  conversationHistory,
  conversationVocabulary,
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
    const requestPair = preferences();
    const profileHeader = request.headers.get("X-Wordgrove-Profile");
    // Status and End retain the captured owner profile after a profile switch.
    // Start alone requires the currently active profile, both before and after body parsing.
    if (path === "voice-call" || path === "voice-call-end") {
      if (!profileHeader)
        throw new CallError(400, "Choose a learning profile.");
      const profile = id.parse(profileHeader);
      const privateReply = (value: unknown) =>
        Response.json(value, {
          headers: { "Cache-Control": "private, no-store" },
        });
      if (!mutation) {
        if (path !== "voice-call")
          throw new CallError(405, "Read call status only.");
        const requested = new URL(request.url).searchParams.get("requestId");
        return privateReply(
          requested === null
            ? activeCallStatus(db, profile)
            : callStatus(db, profile, id.parse(requested)),
        );
      }
      if (path === "voice-call-end") {
        const v = z
          .object({ requestId: id, abandon: z.boolean().optional() })
          .strict()
          .parse(await jsonBody(request));
        return privateReply(
          await callRuntime().end(profile, v.requestId, v.abandon),
        );
      }
      assertProfile(db, profile);
      const v = z
        .object({
          requestId: id,
          vocabularySetId: id,
          expectedRevision: z.number().int().positive(),
          sdp: z.string().min(1).max(callCaps.offerBytes),
          consent: z.literal(true),
        })
        .strict()
        .parse(await jsonBody(request));
      assertProfile(db, profile);
      if (
        !v.sdp.startsWith("v=0") ||
        v.sdp.includes("\0") ||
        Buffer.byteLength(v.sdp) > callCaps.offerBytes
      )
        throw new CallError(400, "Voice connection offer is invalid.");
      return privateReply(
        await callRuntime().start(
          profile,
          v.requestId,
          {
            vocabularySetId: v.vocabularySetId,
            expectedRevision: v.expectedRevision,
          },
          v.sdp,
        ),
      );
    }
    const exempt =
      path === "state" ||
      (mutation &&
        ["profile-create", "profile-switch", "preferences"].includes(
          path || "",
        ));
    const assertAccepted = () => {
      if (profileHeader && !exempt) assertProfile(db, id.parse(profileHeader));
    };
    assertAccepted();
    if (
      [
        "practice",
        "answer",
        "set-start",
        "set-definitions",
        "new-conversation",
        "tutor",
      ].includes(path || "") &&
      !profileHeader
    )
      throw new HttpError(400, "Choose a learning profile.");
    if (["reply-voice", "reply-voice-audio"].includes(path || "")) {
      if (!profileHeader)
        throw new HttpError(400, "Choose a learning profile.");
      const profile = id.parse(profileHeader);
      if (mutation) {
        if (path !== "reply-voice")
          throw new HttpError(405, "Read audio only.");
        const v = z
          .object({
            messageId: id,
            voice: z.enum(["marin", "cedar"]),
            consent: z.literal(true),
          })
          .strict()
          .parse(await jsonBody(request));
        assertAccepted();
        return Response.json(
          await generateVoice(profile, v.messageId, v.voice),
          { headers: { "Cache-Control": "private, no-store" } },
        );
      }
      const url = new URL(request.url);
      const message = id.parse(url.searchParams.get("messageId")),
        voice = z.enum(["marin", "cedar"]).parse(url.searchParams.get("voice"));
      if (path === "reply-voice")
        return Response.json(voiceStatus(db, profile, message, voice), {
          headers: { "Cache-Control": "private, no-store" },
        });
      const owner = voiceOwner(db, profile, message, voice);
      const status = voiceStatus(db, profile, message, voice);
      if (!owner || !status.available || !validAudio(owner))
        throw new HttpError(
          409,
          "Saved audio unavailable. No new request was sent.",
        );
      return new Response(new Uint8Array(owner.audio!), {
        headers: {
          "Content-Type": "audio/wav",
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    const requestLevel = captureLevel(db, requestPair);
    if (!mutation) {
      if (path === "vocabulary-sets")
        return reply(listVocabularySets(db, requestPair));
      if (path === "vocabulary-set")
        return reply(
          readVocabularySet(
            db,
            id.parse(new URL(request.url).searchParams.get("id")),
            requestPair,
          ),
        );
      if (path === "vocabulary-mutation")
        return reply(
          readVocabularyMutation(
            db,
            id.parse(new URL(request.url).searchParams.get("requestId")),
            requestPair,
          ),
        );
      if (path === "manual-meaning")
        return reply(
          readManualMeaning(
            db,
            id.parse(new URL(request.url).searchParams.get("requestId")),
            requestPair,
          ),
        );
      if (path === "word-example")
        return reply(
          readExample(
            db,
            id.parse(new URL(request.url).searchParams.get("requestId")),
            requestPair,
          ),
        );
      if (path === "set-lesson") {
        const p = requestPair,
          requested = new URL(request.url).searchParams.get("id"),
          requestId = new URL(request.url).searchParams.get("requestId"),
          value = requestId
            ? (
                db
                  .prepare(
                    "SELECT id FROM lesson_runs WHERE request_id=? AND learning=? AND native=?",
                  )
                  .get(id.parse(requestId), p.learning, p.native) as
                  { id: string } | undefined
              )?.id
            : requested
              ? id.parse(requested)
              : activeSet(db, p)?.id;
        return reply(
          value
            ? {
                ...readSet(db, value, p),
                namedContext: namedLessonContext(db, value, p),
              }
            : null,
        );
      }
      if (path === "lesson") {
        const p = requestPair,
          requested = new URL(request.url).searchParams.get("id");
        const lessonId = requested
          ? id.parse(requested)
          : activeLesson(db, p)?.id;
        return reply(lessonId ? readLesson(db, lessonId, p) : null);
      }
      if (path === "coaching") return reply(coachingHistory(db, requestPair));
      if (path === "skills") return reply(skillProgress(db, requestPair));
      if (path === "state")
        return reply({
          profiles: profiles(db),
          profile: currentProfile(db),
          words: words(),
          progress: progress(),
          companion: companionState(db, requestPair),
          preferences: requestPair,
          liveConfigured: Boolean(process.env.OPENAI_API_KEY),
          usage: usageList(),
          conversations: conversations(requestPair),
        });
      if (path === "conversation") {
        const conversationId = id.parse(
          new URL(request.url).searchParams.get("id"),
        );
        return reply({
          messages: conversationHistory(conversationId, requestPair),
          vocabularyContext: await conversationVocabulary(
            conversationId,
            requestPair,
          ),
        });
      }
      throw new HttpError(404, "Route not found.");
    }
    if (path === "audio-coach") {
      const pair = requestPair;
      const bytes = await boundedBody(request, 2 * 1024 * 1024 + 16384);
      const parsed = await new Request("http://127.0.0.1", {
        method: "POST",
        headers: { "content-type": request.headers.get("content-type") || "" },
        body: bytes,
      }).formData();
      assertAccepted();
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
          undefined,
          Date.now(),
          assertAccepted,
        ),
      );
    }
    if (path === "extract") {
      if (extractionBusy)
        throw new HttpError(429, "An import is already running. Please wait.");
      extractionBusy = true;
      const p = requestPair;
      try {
        if (
          !request.headers
            .get("content-type")
            ?.startsWith("multipart/form-data")
        )
          throw new HttpError(
            415,
            "Upload one image or PDF. Type or dictate individual words in the manual form.",
          );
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
          throw new HttpError(400, "Upload exactly one image or PDF.");
        let text = "",
          image: Buffer | undefined,
          pdf: Buffer | undefined;
        const file = entries[0][1];
        if (file.type === "application/pdf") {
          const validated = await validatePdf(file);
          pdf = validated.buffer;
          text = validated.info.text;
        } else {
          const media = await validateMedia(file, { imageOnly: true });
          image = media.buffer;
        }
        assertAccepted();
        const result = await extractWords(text, p, image, pdf, requestLevel);
        return reply({
          words: result,
          mode: "live",
          preferences: p,
          source: "live",
        });
      } finally {
        extractionBusy = false;
      }
    }
    const body = await jsonBody(request);
    assertAccepted();
    if (path === "coaching-status") {
      z.object({}).strict().parse(body);
      recoverPaidJobs(db);
      return reply(coachingHistory(db, requestPair));
    }
    if (path === "audio-prompt") {
      const v = z.object({ wordId: id }).strict().parse(body);
      return reply(audioPrompt(db, requestPair, v.wordId));
    }
    if (path === "set-definitions") {
      const v = z
        .object({
          vocabularySetId: id,
          expectedRevision: z.number().int().positive(),
        })
        .strict()
        .parse(body);
      const set = ownedLearningSet(db, requestPair, v, 20);
      return reply(
        previewDefinitions(
          db,
          requestPair,
          set.words.map((w) => w.id),
        ),
      );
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
        submitSetWorksheet(db, v.lessonId, v.stageId, requestPair, v.rows),
      );
    }
    if (path === "set-start") {
      if ((body as { contract?: unknown }).contract === "named-set-v1") {
        const requestIdentity = id.parse(
          (body as { requestId: unknown }).requestId,
        );
        const parsed = z
          .object({
            contract: z.literal("named-set-v1"),
            requestId: id,
            mode: z.enum(["free", "live"]),
            vocabularySetId: id,
            expectedRevision: z.number().int().positive(),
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
              .default([]),
          })
          .strict()
          .safeParse(body);
        if (!parsed.success)
          preOwnerFailure(
            db,
            requestIdentity,
            new HttpError(
              400,
              "Check the supplied lesson inputs before starting.",
            ),
          );
        const v = parsed.data!;
        const saved = reserveNamedLesson(db, requestPair, v, requestLevel);
        const result = await startSet(
          v.requestId,
          v.mode,
          requestPair,
          saved.wordIds,
          saved.name,
          saved.manualDefinitions,
          requestLevel,
        );
        return reply({
          ...result,
          namedContext: namedLessonContext(db, saved.id, requestPair),
        });
      }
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
        p = requestPair;
      if (
        !db
          .prepare(
            "SELECT 1 FROM lesson_runs WHERE request_id=? AND learning=? AND native=?",
          )
          .get(v.requestId, p.learning, p.native) ||
        db
          .prepare("SELECT 1 FROM named_lesson_bindings WHERE request_id=?")
          .get(v.requestId)
      )
        throw new LearningContextError(
          409,
          "Choose a named set to start a new lesson.",
        );
      return reply(
        await startSet(
          v.requestId,
          v.mode,
          p,
          v.wordIds,
          v.name,
          v.manualDefinitions ?? [],
          requestLevel,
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
      readSet(db, v.lessonId, requestPair);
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
          requestPair,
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
        continueSet(db, v.lessonId, v.stageId, requestPair, v.answer),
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
        p = requestPair;
      readSet(db, v.lessonId, p);
      recoverPaidJobs(db);
      if (v.action === "abandon") abandonLesson(db, v.lessonId, p);
      else if (v.action !== "read")
        pauseLesson(db, v.lessonId, p, v.action === "pause");
      return reply(readSet(db, v.lessonId, p));
    }
    if (path === "set-prepare") {
      const v = z.object({ lessonId: id }).strict().parse(body),
        p = requestPair,
        saved = setPreparation(db, v.lessonId, p);
      return reply(
        await startSet(
          saved.requestId,
          saved.mode,
          p,
          saved.wordIds,
          saved.name,
          saved.manualDefinitions,
          requestLevel,
        ),
      );
    }
    if (path === "lesson-prepare") {
      const v = z.object({ lessonId: id }).strict().parse(body),
        pair = requestPair;
      const saved = preparationRequest(db, v.lessonId, pair);
      return reply(
        await startLesson(saved.requestId, saved.mode, pair, requestLevel),
      );
    }
    if (path === "lesson-start") {
      const v = z
        .object({ requestId: id, mode: z.enum(["free", "live"]) })
        .strict()
        .parse(body);
      const pair = requestPair;
      if (
        !db
          .prepare(
            "SELECT 1 FROM lesson_runs WHERE request_id=? AND learning=? AND native=?",
          )
          .get(v.requestId, pair.learning, pair.native)
      )
        throw new LearningContextError(
          409,
          "Choose a named set to start a new lesson.",
        );
      return reply(await startLesson(v.requestId, v.mode, pair, requestLevel));
    }
    if (path === "lesson-answer") {
      const v = z
        .object({ lessonId: id, stepId: id, answer: z.string().max(2000) })
        .strict()
        .parse(body);
      return reply(
        submitLessonStep(db, v.lessonId, v.stepId, requestPair, v.answer),
      );
    }
    if (path === "lesson-expose") {
      const v = z
        .object({ lessonId: id, stepId: id, kind: z.enum(["hint", "reveal"]) })
        .strict()
        .parse(body);
      return reply(
        exposeLessonStep(db, v.lessonId, v.stepId, requestPair, v.kind),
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
        p = requestPair;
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
      return reply(selectOutfit(db, requestPair, v.outfit));
    }
    if (path === "expression-start") {
      const v = z.object({ wordId: id }).strict().parse(body);
      return reply(startExpression(db, requestPair, v.wordId));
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
        submitExpression(db, requestPair, v.id, v.sentence, v.source),
      );
    }
    if (path === "vocabulary-set-mutate")
      return reply(
        mutateVocabularySet(db, vocabularyMutation.parse(body), requestPair),
      );
    if (path === "manual-meaning") {
      const v = manualMeaningRequest.parse(body);
      recoverPaidJobs(db);
      return reply(
        await suggestManualMeaning(
          db,
          v.requestId,
          v.term,
          requestPair,
          v.consent,
          requestLevel,
          undefined,
          assertAccepted,
        ),
      );
    }
    if (path === "word-example") {
      const v = z
        .object({ requestId: id, wordId: id, consent: z.literal(true) })
        .strict()
        .parse(body);
      recoverPaidJobs(db);
      return reply(
        await generateExample(
          db,
          v.requestId,
          v.wordId,
          requestPair,
          v.consent,
          requestLevel,
          undefined,
          assertAccepted,
        ),
      );
    }
    if (path === "word-example-apply") {
      const v = z.object({ previewId: id }).strict().parse(body);
      return reply(applyExample(db, v.previewId, requestPair));
    }
    if (path === "profile-level") {
      const v = z
        .object({
          level: levelSchema.nullable(),
          expectedRevision: z.number().int().nonnegative(),
        })
        .strict()
        .parse(body);
      return reply(
        setProfileLevel(
          db,
          requestLevel.profileId,
          v.level,
          v.expectedRevision,
        ),
      );
    }
    if (path === "profile-create") {
      const v = z
        .object({
          learning: preferencesSchema.shape.learning,
          native: preferencesSchema.shape.native,
          activate: z.boolean().default(false),
        })
        .strict()
        .parse(body);
      return reply(
        createProfile(
          db,
          { learning: v.learning, native: v.native },
          v.activate,
        ),
      );
    }
    if (path === "profile-switch") {
      const v = z.object({ id }).strict().parse(body);
      return reply(switchProfile(db, v.id));
    }
    if (path === "preferences") {
      const p = preferencesSchema.parse(body);
      setPreferences(p);
      return reply({ ok: true });
    }
    if (path === "save") {
      const v = z
        .object({
          words: z.array(wordSchema).min(1).max(100),
          source: z.enum(["manual", "demo", "live"]),
          preferences: preferencesSchema,
          setId: id.optional(),
          setRevision: z.number().int().positive().optional(),
          requestId: id.optional(),
        })
        .strict()
        .parse(body);
      if (
        v.source === "demo" &&
        (v.preferences.learning !== "English" ||
          v.preferences.native !== "Ukrainian")
      )
        throw new HttpError(400, "Demo words use English → Ukrainian only.");
      if (
        profileHeader &&
        (v.preferences.learning !== requestPair.learning ||
          v.preferences.native !== requestPair.native)
      )
        throw new HttpError(
          409,
          "Save these words in their original learning profile.",
        );
      if (v.setId || v.setRevision || v.requestId) {
        if (!v.setId || !v.setRevision || !v.requestId)
          throw new HttpError(
            400,
            "Set saves need the set, revision and request ID.",
          );
        if (
          v.preferences.learning !== requestPair.learning ||
          v.preferences.native !== requestPair.native
        )
          throw new HttpError(409, "Save into the set's own profile.");
        return reply(
          saveWordsToVocabularySet(
            db,
            {
              requestId: v.requestId,
              setId: v.setId,
              expectedRevision: v.setRevision,
              words: v.words,
              source: v.source,
            },
            requestPair,
            (words) => addWords(words, v.source, requestPair),
          ),
        );
      }
      if (v.words.length > 20)
        throw new HttpError(400, "Save up to 20 loose words at once.");
      return reply(addWords(v.words, v.source, v.preferences));
    }
    if (path === "demo") {
      z.object({}).strict().parse(body);
      if (
        profileHeader &&
        (requestPair.learning !== "English" ||
          requestPair.native !== "Ukrainian")
      )
        throw new HttpError(
          409,
          "Select the English → Ukrainian profile before adding sample words.",
        );
      if (!profileHeader)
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
      if (
        profileHeader &&
        !db
          .prepare(
            "SELECT id FROM words WHERE id=? AND learning=? AND native=?",
          )
          .get(v.id, requestPair.learning, requestPair.native)
      )
        throw new HttpError(404, "Word not found for this learning profile.");
      updateWord(v.id, v);
      return reply({ ok: true });
    }
    if (path === "delete") {
      const v = z.object({ id }).strict().parse(body);
      if (
        profileHeader &&
        !db
          .prepare(
            "SELECT id FROM words WHERE id=? AND learning=? AND native=?",
          )
          .get(v.id, requestPair.learning, requestPair.native)
      )
        throw new HttpError(404, "Word not found for this learning profile.");
      deleteWord(v.id);
      return reply({ ok: true });
    }
    if (path === "practice") {
      const v = z
        .object({
          kind: z.enum(["review", "quiz"]),
          vocabularySetId: id,
          expectedRevision: z.number().int().positive(),
        })
        .strict()
        .parse(body);
      return reply(startPractice(v.kind, Date.now(), v, requestPair));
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
        .object({
          mode: z.enum(["demo", "live"]),
          vocabularySetId: id,
          expectedRevision: z.number().int().positive(),
        })
        .strict()
        .parse(body);
      return reply(newConversation(v.mode, requestPair, v));
    }
    if (path === "tutor") {
      const v = z
        .object({
          id,
          text: z.string().trim().min(1).max(2000),
          focusWordId: id.optional(),
          setId: id.optional(),
          vocabularySetId: id.optional(),
          expectedRevision: z.number().int().positive().optional(),
        })
        .strict()
        .parse(body);
      if (
        Boolean(v.vocabularySetId) !== Boolean(v.expectedRevision) ||
        (v.setId && v.vocabularySetId)
      )
        throw new HttpError(400, "Choose one complete vocabulary context.");
      return reply(
        await tutorTurn(
          v.id,
          v.text,
          v.focusWordId,
          v.setId,
          requestPair,
          requestLevel,
          v.vocabularySetId
            ? {
                vocabularySetId: v.vocabularySetId,
                expectedRevision: v.expectedRevision!,
              }
            : undefined,
        ),
      );
    }
    throw new HttpError(404, "Route not found.");
  } catch (error) {
    if (error instanceof CallError)
      return Response.json(
        { error: error.message, code: error.code },
        {
          status: error.status,
          headers: { "Cache-Control": "private, no-store" },
        },
      );
    if (error instanceof NamedLessonNotReserved)
      return reply({ error: error.message, code: error.code }, error.status);
    if (error instanceof LearningContextError)
      return reply({ error: error.message, code: error.code }, error.status);
    if (error instanceof TalkContextError)
      return reply({ error: error.message, code: error.code }, error.status);
    if (error instanceof ProfileChangedError)
      return reply(
        { error: error.message, code: "PROFILE_CHANGED" },
        error.status,
      );
    if (error instanceof ImportFailure)
      return reply(
        { error: error.message, code: error.code, stage: error.stage },
        error.status,
      );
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
