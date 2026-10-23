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
export type AppState = {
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
  | "Speaking"
  | "Settings";
export type PanelProps = {
  state: AppState;
  refresh: () => Promise<void>;
  notify: (message: string) => void;
  go: (tab: Tab) => void;
  changePreferences: (pair: Preferences) => Promise<void>;
};
export async function api<T = Record<string, unknown>>(
  route: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch(
    `/api/${route}`,
    body === undefined
      ? { cache: "no-store" }
      : {
          method: "POST",
          headers:
            body instanceof FormData
              ? {}
              : { "Content-Type": "application/json" },
          body: body instanceof FormData ? body : JSON.stringify(body),
        },
  );
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The server could not finish this request. Please retry.");
  }
  if (!response.ok)
    throw new ApiError(
      result.error || "Something went wrong. Please retry.",
      response.status,
    );
  return result as T;
}
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
