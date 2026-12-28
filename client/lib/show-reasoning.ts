import { useSyncExternalStore } from "react";

const KEY = "medatlas:show-reasoning";
const listeners = new Set<() => void>();

export const reasoningOn = () => localStorage.getItem(KEY) === "1";

/** Ask the assistant to think first and show its thoughts; off unless the user turns it on (kept in this browser). */
export function useShowReasoning() {
  const on = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    reasoningOn,
    () => false,
  );
  const set = (value: boolean) => {
    localStorage.setItem(KEY, value ? "1" : "0");
    listeners.forEach((listener) => listener());
  };
  return [on, set] as const;
}
