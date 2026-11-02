"use client";
import { useI18n } from "./i18n/provider";

import { useEffect, useRef } from "react";
import { Plus } from "lucide-react";
import type { PanelProps } from "./types";
export type SetCreation = "blank" | "link" | "sample";
export function createSet(
  props: Pick<PanelProps, "state" | "go">,
  kind: SetCreation = "blank",
) {
  sessionStorage.setItem(
    `wordgrove-create-set:${props.state.profile.id}`,
    kind,
  );
  props.go("Library");
}
export default function QuickAdd(props: PanelProps) {
  const { t, present, date, number } = useI18n();

  const held = useRef(new Set<string>());
  useEffect(() => {
    const release = (e: KeyboardEvent) => held.current.delete(e.key),
      clear = () => held.current.clear();
    window.addEventListener("keyup", release);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", clear);
    };
  }, []);
  return (
    <button
      className="silver-primary"
      onKeyDown={(e) => {
        if (!["Enter", " "].includes(e.key)) return;
        if (e.repeat || held.current.has(e.key)) e.preventDefault();
        else held.current.add(e.key);
      }}
      onClick={(e) => {
        if (e.detail <= 1) createSet(props);
      }}
    >
      <Plus size={18} />
      {t("sets.createSet")}
    </button>
  );
}
