"use client";
import { useProfileApi } from "./profile-context";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { Outfit } from "@/lib/companion";
import { type PanelProps } from "./types";

export const wardrobe: { id: Outfit; name: string; requirement: string }[] = [
  { id: "plain", name: "Just Pippa", requirement: "Always yours" },
  { id: "bonnet", name: "Linen bonnet", requirement: "Always yours" },
  { id: "neckerchief", name: "Gingham scarf", requirement: "Always yours" },
  {
    id: "embroidery",
    name: "Embroidered scarf",
    requirement: "1 spaced-recall word",
  },
  { id: "satchel", name: "Book satchel", requirement: "5 spaced-recall words" },
  {
    id: "ribbon",
    name: "Ribbon bonnet",
    requirement: "15 spaced-recall words",
  },
  {
    id: "flower",
    name: "Little daisy",
    requirement: "3 expression-practice days",
  },
];

const reactionSource = (outfit: Outfit, verdict: "correct" | "incorrect") =>
  `/illustrations/pippa-pixel/reactions-v1/${outfit}-${verdict}.png`;

export default function Pippa({
  state,
  refresh,
  notify,
  mood = "calm",
  celebrate = "",
  quizItemId,
  quizVerdict,
}: PanelProps & {
  mood?: "calm" | "curious";
  celebrate?: string;
  quizItemId?: string;
  quizVerdict?: "correct" | "incorrect";
}) {
  const api = useProfileApi();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Outfit>(state.companion.selected);
  const [reaction, setReaction] = useState<{
    key: string;
    kind: "correct" | "incorrect" | "celebrate";
    scope?: string;
    celebration?: string;
  } | null>(null);
  const consumedAnswers = useRef(new Set<string>());
  const consumedCelebrations = useRef(new Set<string>());
  const welcomeConsumed = useRef(false);
  const generation = useRef(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      setReducedMotion(media.matches);
      if (media.matches) setReaction(null);
    };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (
      reducedMotion ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const frames = (["correct", "incorrect"] as const).map((verdict) => {
      const image = new Image();
      image.src = reactionSource(selected, verdict);
      return image;
    });
    return () => {
      frames.forEach((image) => {
        image.src = "";
      });
    };
  }, [selected, reducedMotion]);
  useEffect(
    () => setSelected(state.companion.selected),
    [
      state.companion.selected,
      state.preferences.learning,
      state.preferences.native,
    ],
  );
  useEffect(() => {
    const run = ++generation.current;
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setReaction(null);
    const cleanup = () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      if (generation.current === run) {
        generation.current++;
        setReaction(null);
      }
    };
    // A verdict is a primitive server-result signal, not a choice/pending signal.
    if (quizItemId && quizVerdict && consumedAnswers.current.has(quizItemId))
      return cleanup;
    let welcome = !welcomeConsumed.current;
    try {
      welcome &&= !localStorage.getItem("wordgrove-pippa-welcome");
    } catch {
      /* Local storage is optional. */
    }
    const candidate =
      quizItemId && quizVerdict
        ? { key: `answer:${quizItemId}`, kind: quizVerdict, scope: quizItemId }
        : celebrate && !consumedCelebrations.current.has(celebrate)
          ? {
              key: `celebrate:${celebrate}`,
              kind: "celebrate" as const,
              scope: quizItemId,
              celebration: celebrate,
            }
          : welcome
            ? { key: "welcome", kind: "celebrate" as const, scope: quizItemId }
            : null;
    if (!candidate) return cleanup;
    const consume = () => {
      if (quizItemId && quizVerdict) consumedAnswers.current.add(quizItemId);
      if (celebrate) consumedCelebrations.current.add(celebrate);
      welcomeConsumed.current = true;
      try {
        localStorage.setItem("wordgrove-pippa-welcome", "seen");
      } catch {
        /* Learning state stays on the server. */
      }
    };
    if (
      reducedMotion ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      consume(); // Enabling motion later must not replay this result.
      return cleanup;
    }
    // Cancelled StrictMode setup does not consume an event before its first frame.
    frame = requestAnimationFrame(() => {
      if (generation.current !== run) return;
      consume();
      setReaction(candidate);
      timer = setTimeout(
        () => {
          if (generation.current === run) setReaction(null);
        },
        candidate.kind === "celebrate" ? 260 : 240,
      );
    });
    return cleanup;
  }, [quizItemId, quizVerdict, celebrate, reducedMotion]);
  async function choose(outfit: Outfit) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await api("outfit", { outfit });
      setSelected(outfit);
      notify("Pippa’s outfit saved for these languages.");
      void refresh().catch(() =>
        notify("Outfit saved. Counts will refresh when you reload."),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const activeReaction =
    reaction &&
    !reducedMotion &&
    reaction.scope === quizItemId &&
    (reaction.key === "welcome" ||
      (reaction.kind === "celebrate"
        ? reaction.celebration === celebrate
        : reaction.kind === quizVerdict))
      ? reaction
      : null;
  const source = activeReaction
    ? reactionSource(
        selected,
        activeReaction.kind === "incorrect" ? "incorrect" : "correct",
      )
    : `/illustrations/pippa-pixel/${selected === "plain" && !reducedMotion && mood === "curious" ? "curious" : selected}.png`;
  const reactionClass = activeReaction
    ? activeReaction.kind === "celebrate"
      ? "pippa-hop"
      : `pippa-answer-${activeReaction.kind}`
    : "";
  return (
    <aside className="pippa" aria-label="Your companion">
      <button
        ref={trigger}
        className="pippa-trigger"
        aria-label="Pippa’s wardrobe"
        onClick={() => dialog.current?.showModal()}
      >
        <img
          key={activeReaction?.key || "still"}
          className={reactionClass}
          src={source}
          width={192}
          height={192}
          alt=""
        />
        <span>
          Pippa <span aria-hidden="true">↗</span>
        </span>
      </button>
      <p>A little company as you learn.</p>
      <dialog
        ref={dialog}
        className="silver-dialog wardrobe-dialog"
        aria-labelledby="pippa-title"
        onClose={() => trigger.current?.focus()}
      >
        <div className="silver-dialog-heading">
          <h2 id="pippa-title">Pippa’s wardrobe</h2>
          <button
            className="silver-close"
            aria-label="Close wardrobe"
            onClick={() => dialog.current?.close()}
          >
            <X size={20} />
          </button>
        </div>
        <p>
          {state.preferences.learning} → {state.preferences.native} · saved on
          this device
        </p>
        <div
          className="wardrobe-options"
          role="group"
          aria-label="Choose Pippa’s outfit"
        >
          {wardrobe.map((outfit) => {
            const unlocked = state.companion.available.includes(outfit.id);
            if (outfit.id === "flower" && !unlocked) return null;
            return (
              <button
                key={outfit.id}
                aria-pressed={selected === outfit.id}
                disabled={!unlocked || busy}
                onClick={() => void choose(outfit.id)}
              >
                <img
                  src={`/illustrations/pippa-pixel/${outfit.id}.png`}
                  width={96}
                  height={96}
                  alt=""
                />
                <strong>{outfit.name}</strong>
                <span>
                  {unlocked
                    ? selected === outfit.id
                      ? "Wearing · saved"
                      : "Available"
                    : outfit.requirement}
                </span>
              </button>
            );
          })}
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <p className="wardrobe-note">
          Outfits are optional. Earned pieces stay yours, even after a missed
          review or deleting a word. See Progress for the exact milestones.
        </p>
      </dialog>
    </aside>
  );
}
