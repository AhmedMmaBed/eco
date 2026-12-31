// The one place for the store's motion feel. CSS uses the same curves through
// tailwind.config.js (ease-laly, ease-laly-spring); keep the two in step.

/** Leaves fast and settles softly: entrances and reveals. */
export const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1]
/** Slow start, quick end: something being picked up and thrown. */
export const EASE_THROW: [number, number, number, number] = [0.5, -0.2, 0.7, 0.4]

export const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches
