"use client";
import { useEffect, useRef, type RefObject } from "react";
import type { CallActivity } from "./call-audio-meter";
export default function CallOrb({
  outfit,
  label,
  activity,
  phase,
  acknowledged,
}: {
  outfit: string;
  label: string;
  activity: RefObject<CallActivity | null>;
  phase: string;
  acknowledged: boolean;
}) {
  const input = useRef<HTMLSpanElement>(null),
    output = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const paint: CallActivity = (mic, remote) => {
      for (const [element, level] of [
        [input.current, mic],
        [output.current, remote],
      ] as const) {
        if (!element) continue;
        element.style.transform = `scale(${motion.matches ? 1 : 1 + level * 0.08})`;
        element.style.opacity = motion.matches ? "0" : String(level * 0.7);
      }
    };
    activity.current = paint;
    const reset = () => paint(0, 0);
    motion.addEventListener("change", reset);
    return () => {
      if (activity.current === paint) activity.current = null;
      motion.removeEventListener("change", reset);
      reset();
    };
  }, [activity]);
  return (
    <div className="talk-pippa call-orb" data-call-phase={phase}>
      <span
        className="call-orb-ring call-orb-input"
        aria-hidden="true"
        ref={input}
      />
      <span
        className="call-orb-ring call-orb-output"
        aria-hidden="true"
        ref={output}
      />
      <img
        src={`/illustrations/pippa-pixel/${outfit}.png`}
        width={192}
        height={192}
        alt={label}
        className={acknowledged ? "talk-ack" : ""}
        draggable={false}
      />
    </div>
  );
}
