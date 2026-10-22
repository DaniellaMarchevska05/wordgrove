"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { Outfit } from "@/lib/companion";
import { api, type PanelProps } from "./types";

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

export default function Pippa({
  state,
  refresh,
  notify,
  mood = "calm",
  celebrate = "",
}: PanelProps & { mood?: "calm" | "curious"; celebrate?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Outfit>(state.companion.selected);
  const [hop, setHop] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      setReducedMotion(media.matches);
      if (media.matches) setHop(false);
    };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(
    () => setSelected(state.companion.selected),
    [
      state.companion.selected,
      state.preferences.learning,
      state.preferences.native,
    ],
  );
  useEffect(() => {
    let welcome = false;
    try {
      welcome = !localStorage.getItem("wordgrove-pippa-welcome");
      localStorage.setItem("wordgrove-pippa-welcome", "seen");
    } catch {
      /* Storage is optional; learning state stays on the server. */
    }
    setHop(false);
    if (
      (welcome || celebrate) &&
      !reducedMotion &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setHop(true);
      const timer = setTimeout(() => setHop(false), 260);
      return () => {
        clearTimeout(timer);
        setHop(false);
      };
    }
  }, [celebrate, reducedMotion]);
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
  const pose =
    selected === "plain"
      ? hop && !reducedMotion
        ? "hop"
        : mood === "curious"
          ? "curious"
          : "plain"
      : selected;
  return (
    <aside className="pippa" aria-label="Your companion">
      <button
        ref={trigger}
        className="pippa-trigger"
        aria-label="Pippa’s wardrobe"
        onClick={() => dialog.current?.showModal()}
      >
        <img
          className={hop && !reducedMotion ? "pippa-hop" : ""}
          src={`/illustrations/pippa-pixel/${pose}.png`}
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
