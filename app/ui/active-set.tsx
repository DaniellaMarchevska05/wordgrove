"use client";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
  type ReactNode,
} from "react";
import type {
  VocabularySetView,
  VocabularySet,
  SetMutationResult,
} from "@/lib/vocabulary-sets";
import { useProfileApi } from "./profile-context";
import { useI18n } from "./i18n/provider";
import { message, type MessageValue } from "@/lib/i18n/messages";
type Pointer = { id: string; revision: number };
type Context = {
  set: VocabularySetView | null;
  pointer: Pointer | null;
  loading: boolean;
  error: MessageValue;
  list: (VocabularySet & { wordCount: number })[];
  choose: (id: string) => Promise<void>;
  adopt: (set: VocabularySetView) => void;
  reload: () => Promise<void>;
  confirm: (value: SetMutationResult) => void;
};
const ActiveSetContext = createContext<Context | null>(null);
export function ActiveSetProvider({
  profile,
  children,
}: {
  profile: string;
  children: ReactNode;
}) {
  const api = useProfileApi(),
    key = `wordgrove-active-set:${profile}`;
  const [pointer, setPointer] = useState<Pointer | null>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(key) || "null");
      return typeof v?.id === "string" &&
        Number.isInteger(v.revision) &&
        v.revision > 0
        ? v
        : null;
    } catch {
      return null;
    }
  });
  const [set, setSet] = useState<VocabularySetView | null>(null),
    [list, setList] = useState<Context["list"]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState<MessageValue>("");
  const epoch = useRef(0),
    mounted = useRef(true),
    current = useRef(pointer);
  current.current = pointer;
  const confirmationSequence = useRef(0);
  const confirmations = useRef(
    new Map<string, { sequence: number; value: VocabularySetView | null }>(),
  );
  const mergeList = (entries: Context["list"], started: number) => {
    const result = new Map(entries.map((s) => [s.id, s]));
    for (const [id, receipt] of confirmations.current) {
      if (receipt.sequence <= started) continue;
      const value = receipt.value;
      if (!value) result.delete(id);
      else if (!result.has(id) || result.get(id)!.revision <= value.revision)
        result.set(id, { ...value, wordCount: value.words.length });
    }
    return [...result.values()];
  };
  const adopt = useCallback(
    (value: VocabularySetView) => {
      ++epoch.current;
      const p = { id: value.id, revision: value.revision };
      current.current = p;
      setPointer(p);
      setSet(value);
      setList((old) => [
        ...old.filter((s) => s.id !== value.id),
        { ...value, wordCount: value.words.length },
      ]);
      setError("");
      setLoading(false);
      try {
        localStorage.setItem(key, JSON.stringify(p));
      } catch {}
    },
    [key],
  );
  const confirm = useCallback(
    (result: SetMutationResult) => {
      const value = result.current;
      confirmations.current.set(result.receipt.setId, {
        sequence: ++confirmationSequence.current,
        value,
      });
      setList((old) =>
        value
          ? [
              ...old.filter((s) => s.id !== value.id),
              { ...value, wordCount: value.words.length },
            ]
          : old.filter((s) => s.id !== result.receipt.setId),
      );
      if (current.current?.id === result.receipt.setId) {
        if (value) adopt(value);
        else {
          ++epoch.current;
          setLoading(false);
          setSet(null);
          setError(message("setFirst.changed"));
        }
      }
    },
    [adopt],
  );
  const read = useCallback(
    async (id: string, expected?: number) => {
      const op = ++epoch.current,
        started = confirmationSequence.current;
      setLoading(true);
      setError("");
      setSet(null);
      try {
        const [entries, fetched] = await Promise.all([
          api<Context["list"]>("vocabulary-sets"),
          id
            ? api<VocabularySetView | null>(
                `vocabulary-set?id=${encodeURIComponent(id)}`,
              )
            : Promise.resolve(null),
        ]);
        if (!mounted.current || op !== epoch.current) return;
        setList(mergeList(entries, started));
        const receipt = confirmations.current.get(id);
        const value =
          receipt && receipt.sequence > started
            ? receipt.value === null
              ? null
              : fetched && fetched.revision > receipt.value.revision
                ? fetched
                : receipt.value
            : fetched;
        if (
          id &&
          (!value || (expected !== undefined && value.revision !== expected))
        ) {
          setError(message("setFirst.changed"));
          return;
        }
        if (value) {
          const p = { id: value.id, revision: value.revision };
          current.current = p;
          setPointer(p);
          setSet(value);
          try {
            localStorage.setItem(key, JSON.stringify(p));
          } catch {}
        }
      } catch (e) {
        if (mounted.current && op === epoch.current) setError(e as Error);
      } finally {
        if (mounted.current && op === epoch.current) setLoading(false);
      }
    },
    [api, key],
  );
  const choose = useCallback(
    async (id: string) => {
      if (!id) return;
      await read(id);
    },
    [read],
  );
  const reload = useCallback(
    () => read(current.current?.id || "", current.current?.revision),
    [read],
  );
  useEffect(() => {
    mounted.current = true;
    if (profile !== "loading") void reload();
    return () => {
      mounted.current = false;
      ++epoch.current;
    };
  }, [reload, profile]);
  return (
    <ActiveSetContext.Provider
      value={{
        set,
        pointer,
        loading,
        error,
        list,
        choose,
        adopt,
        reload,
        confirm,
      }}
    >
      {children}
    </ActiveSetContext.Provider>
  );
}
export function useActiveSet() {
  const value = useContext(ActiveSetContext);
  if (!value) throw Error("ActiveSetProvider required");
  return value;
}
export function SetChoice({
  disabled = false,
  limit = 100,
}: {
  disabled?: boolean;
  limit?: number;
}) {
  const active = useActiveSet(),
    { t, present } = useI18n();
  return (
    <div className="set-choice">
      <label>
        {t("setFirst.set")}
        <select
          disabled={disabled || active.loading}
          value={active.pointer?.id || ""}
          onChange={(e) => void active.choose(e.target.value)}
        >
          <option value="">{t("setFirst.choose")}</option>
          {active.pointer &&
            !active.list.some((s) => s.id === active.pointer!.id) && (
              <option value={active.pointer.id}>
                {active.set?.title || t("setFirst.unavailable")}
              </option>
            )}
          {active.list.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
      </label>
      {active.loading && <p role="status">{t("sets.loadingSets")}</p>}
      {active.error && (
        <div role="alert">
          {present(active.error)}{" "}
          <button
            onClick={() =>
              void (active.pointer
                ? active.choose(active.pointer.id)
                : active.reload())
            }
            disabled={disabled || active.loading}
          >
            {t("talk.retrySets")}
          </button>
        </div>
      )}
      {active.set && active.set.words.length > limit && (
        <p role="status">{t("setFirst.limit")}</p>
      )}
      {active.set && !active.set.words.length && (
        <p>{t("talk.thisSetIsEmptyAddWordsIn")}</p>
      )}
    </div>
  );
}
