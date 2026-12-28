"use client";

import { useEffect, useRef, useState } from "react";

export type AxolotlMood = "idle" | "thinking" | "happy" | "sad" | "shy" | "peek";

const GILLS = [
  { x: 47, y: 34, angle: -38, size: 0.86 },
  { x: 38, y: 47, angle: -66, size: 1 },
  { x: 36, y: 62, angle: -94, size: 0.84 },
];

function Gill({ x, y, angle, size, delay }: { x: number; y: number; angle: number; size: number; delay: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className="axo-gill" style={{ "--droop": "-34deg" } as React.CSSProperties}>
        <g transform={`rotate(${angle}) scale(${size})`}>
          <g className="axo-frond" style={{ animationDelay: `${delay}s` }}>
            <path d="M-2 -8 L-9 -13 M-1 -14 L-9.5 -20 M0 -20 L-8 -26.5 M1.5 -26 L-5 -33 M2 -8 L8.5 -11 M2.5 -14 L10 -18 M3 -20 L10 -25 M3.5 -26 L9 -32" stroke="var(--gill)" strokeWidth="4.2" strokeLinecap="round" />
            <path d="M-5 4 C-4 -10 -2 -24 2 -35 C6 -24 6 -10 5 4 Z" fill="var(--skin-shade)" />
          </g>
        </g>
      </g>
    </g>
  );
}

function Gills({ mirrored = false }: { mirrored?: boolean }) {
  return (
    <g transform={mirrored ? "matrix(-1 0 0 1 160 0)" : undefined}>
      {GILLS.map((gill, index) => <Gill key={gill.angle} {...gill} delay={index * -0.22 - (mirrored ? 0.11 : 0)} />)}
    </g>
  );
}

function Paw({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 92)`}>
      <g className="axo-paw" fill="var(--skin)" stroke="var(--skin-shade)" strokeWidth="1.5">
        <path d="M-11 -3 C-11 -11 11 -11 11 -3 L11 4 C11 8.5 6 8.5 5.7 5 C5.5 10 0.3 10 0 5.5 C-0.3 10 -5.5 10 -5.7 5 C-6 8.5 -11 8.5 -11 4 Z" />
        {/* Opens the outline at the wrist, so a raised paw runs into its arm. */}
        <path className="axo-raised" d="M-7.4 -12 H7.4 V-5 H-7.4 Z" stroke="none" />
      </g>
    </g>
  );
}

function Arm({ side, x }: { side: "left" | "right"; x: number }) {
  return (
    <g className={`axo-arm axo-arm-${side}`}>
      <path className="axo-raised" d={`M${x} 96 V150`} stroke="var(--outline)" strokeWidth="19" />
      <path d={`M${x} 96 V150`} stroke="var(--skin)" strokeWidth="14.8" />
    </g>
  );
}

/**
 * The MedAtlas mascot, leaning on the top edge of whatever box it is placed in.
 * Its eyes follow the pointer, or the caret when `gaze` is set (0 = start of the text field, 1 = end).
 * Hover: it waves. Tap: it hops, and every third tap in a row it ducks out of sight and peeks back.
 * The parent must be `relative`: y=92 of the viewBox sits on its top edge and the paws hang over it.
 */
export function Axolotl({ mood = "idle", gaze, className = "" }: { mood?: AxolotlMood; gaze?: number; className?: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [taps, setTaps] = useState(0);
  const [reacting, setReacting] = useState(false);
  const reaction = !reacting ? undefined : taps % 3 === 0 ? "duck" : "hop";

  useEffect(() => {
    const follow = (event: PointerEvent) => {
      const box = ref.current?.getBoundingClientRect();
      if (!box) return;
      const dx = event.clientX - (box.left + box.width / 2);
      const dy = event.clientY - (box.top + box.height / 2);
      const reach = Math.min(1, Math.hypot(dx, dy) / 160) / (Math.hypot(dx, dy) || 1);
      ref.current?.style.setProperty("--look", `translate(${dx * reach * 8}px, ${dy * reach * 6}px)`);
    };
    window.addEventListener("pointermove", follow, { passive: true });
    return () => window.removeEventListener("pointermove", follow);
  }, []);

  useEffect(() => {
    if (!reacting) return;
    const timer = setTimeout(() => {
      setReacting(false);
      if (taps % 3 === 0) setTaps(0);
    }, taps % 3 === 0 ? 2000 : 900);
    return () => clearTimeout(timer);
  }, [reacting, taps]);

  const look = mood === "thinking" ? "translate(3px, -5px)" : gaze === undefined ? "var(--look, none)" : `translate(${-7 + gaze * 10}px, 4px)`;
  return (
    <button
      ref={ref}
      type="button"
      aria-label="Say hi to the axolotl"
      onClick={() => {
        setTaps((count) => count + 1);
        setReacting(true);
      }}
      className={`axo-button pointer-events-none absolute bottom-full translate-y-[11.54%] rounded-2xl ${className}`}
    >
    {/* The key restarts the animation when it is tapped again mid-reaction. */}
    <svg key={taps} viewBox="0 0 160 104" aria-hidden="true" data-mood={reaction === "hop" ? "happy" : mood} data-reaction={reaction} fill="none" className="axo block w-full overflow-visible">
      <defs>
        <clipPath id="axo-edge"><rect x="-20" y="-40" width="200" height="132" /></clipPath>
      </defs>
      <g clipPath="url(#axo-edge)">
        <g className="axo-react">
        <g className="axo-head">
          <Gills />
          <Gills mirrored />
          <path d="M80 23 C108 23 127 38 127 61 C127 84 112 100 80 100 C48 100 33 84 33 61 C33 38 52 23 80 23 Z" fill="var(--skin)" />
          <g fill="var(--skin-shade)">
            <circle cx="71" cy="33" r="2" />
            <circle cx="80" cy="30" r="1.5" />
            <circle cx="88" cy="34" r="2.2" />
          </g>
          <ellipse cx="46" cy="71" rx="7" ry="4.5" fill="var(--blush)" />
          <ellipse cx="114" cy="71" rx="7" ry="4.5" fill="var(--blush)" />
          <g className="axo-gaze" style={{ transform: look }}>
            <g className="axo-open-eyes">
              <g className="axo-eyes">
                <circle cx="54" cy="59" r="5.5" fill="var(--face)" />
                <circle cx="106" cy="59" r="5.5" fill="var(--face)" />
                <circle cx="56" cy="57" r="1.8" fill="#fff" />
                <circle cx="108" cy="57" r="1.8" fill="#fff" />
              </g>
            </g>
            <path className="axo-smile-eyes" d="M48 61 Q54 53 60 61 M100 61 Q106 53 112 61" stroke="var(--face)" strokeWidth="3" strokeLinecap="round" />
            <path className="axo-smile" d="M66 68 Q80 80 94 68" stroke="var(--face)" strokeWidth="2.8" strokeLinecap="round" />
            <path className="axo-frown" d="M71 76 Q80 69 89 76" stroke="var(--face)" strokeWidth="2.8" strokeLinecap="round" />
          </g>
        </g>
        </g>
        <Arm side="left" x={40} />
        <Arm side="right" x={120} />
      </g>
      <g className="axo-arm axo-arm-left"><Paw x={40} /></g>
      <g className="axo-arm axo-arm-right"><Paw x={120} /></g>
      <g stroke="var(--accent)" strokeWidth="2">
        <circle className="axo-bubble" cx="138" cy="14" r="5" />
        <circle className="axo-bubble" cx="149" cy="2" r="3" style={{ animationDelay: "0.7s" }} />
      </g>
    </svg>
    </button>
  );
}
