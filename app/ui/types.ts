import {
  message,
  InterfaceError,
  type MessageValue,
} from "@/lib/i18n/messages";
import type { LearningLevel } from "@/lib/learning-level";
import type { Word } from "@/lib/db";
import type { Preferences, WordInput } from "@/lib/validation";
import type { companionState } from "@/lib/companion";
export type { Word, Preferences, WordInput };
export type Progress = {
  total: number;
  due: number;
  mastered: number;
  reviews: number;
  accuracy: number;
  xp: number;
  streak: number;
  today: number;
  activity: { date: string; count: number }[];
};
export type LearningProfile = Preferences & {
  id: string;
  created: number;
  level: LearningLevel | null;
  level_revision: number;
};
export type AppState = {
  profiles: LearningProfile[];
  profile: LearningProfile;
  words: Word[];
  preferences: Preferences;
  progress: Progress;
  companion: ReturnType<typeof companionState>;
  liveConfigured: boolean;
  conversations: { id: string; mode: "demo" | "live"; created: number }[];
  usage: {
    id: string;
    operation: string;
    model: string;
    input_tokens: number;
    output_tokens: number;
    latency: number;
    success: number;
    created: number;
  }[];
};
export type Tab =
  | "Garden"
  | "Library"
  | "Import"
  | "Review"
  | "Quiz"
  | "Lesson"
  | "Tutor"
  | "Settings";
export type PanelProps = {
  state: AppState;
  refresh: () => Promise<void>;
  notify: (message: MessageValue) => void;
  go: (tab: Tab) => void;
  changePreferences: (pair: Preferences) => Promise<void>;
  acceptWord?: (id: string, word: Word | null) => void;
  changeLevel?: (level: LearningLevel | null) => Promise<void>;
};
export async function api<T = Record<string, unknown>>(
  route: string,
  body?: unknown,
  profileId?: string,
): Promise<T> {
  const response = await fetch(
    `/api/${route}`,
    body === undefined
      ? {
          cache: "no-store",
          headers: profileId ? { "X-Wordgrove-Profile": profileId } : undefined,
        }
      : {
          method: "POST",
          headers: {
            ...(body instanceof FormData
              ? {}
              : { "Content-Type": "application/json" }),
            ...(profileId ? { "X-Wordgrove-Profile": profileId } : {}),
          },
          body: body instanceof FormData ? body : JSON.stringify(body),
        },
  );
  let result;
  try {
    result = await response.json();
  } catch {
    throw new InterfaceError("types.theServerCouldNotFinishThisRequest");
  }
  if (
    !response.ok &&
    result.code === "PROFILE_CHANGED" &&
    typeof window !== "undefined"
  )
    window.dispatchEvent(new Event("wordgrove-profile-stale"));
  if (!response.ok)
    throw new ApiError(
      result.error || "Something went wrong. Please retry.",
      response.status,
      result.code,
    );
  return result as T;
}
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

export const meaningLabel = (p: Preferences) =>
  message(
    p.learning === p.native
      ? "practice.meaning_19cd7"
      : "practice.translation_ac26a",
  );
export const pairDescription = (p: Preferences) =>
  p.learning === p.native
    ? `${p.learning} · meanings in ${p.native}`
    : `${p.learning} → ${p.native}`;
