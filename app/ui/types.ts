import type { Word } from "@/lib/db";
import type { Preferences, WordInput } from "@/lib/validation";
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
  | "Tutor"
  | "Speaking"
  | "Settings";
export type PanelProps = {
  state: AppState;
  refresh: () => Promise<void>;
  notify: (message: string) => void;
  go: (tab: Tab) => void;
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
    throw new Error(result.error || "Something went wrong. Please retry.");
  return result as T;
}
