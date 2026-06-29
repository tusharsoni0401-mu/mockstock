// Feature-detected haptic feedback. `navigator.vibrate` exists on Android/Chrome
// but NOT on iOS Safari (and desktops have no vibration motor), so every call
// degrades to a silent no-op. Engagement code always pairs a haptic with a
// visual cue, so nothing is lost where vibration is unavailable.

export type HapticKind = "fill" | "dividend" | "loss" | "warning" | "tap";

const PATTERNS: Record<HapticKind, number | number[]> = {
  fill: [18, 40, 18], // crisp double-tap on a fill
  dividend: [30, 60, 120], // building "you earned" pulse
  loss: 200, // one heavy buzz on a survival loss
  warning: [40, 40, 40], // urgent triple as the window closes
  tap: 10, // light press confirmation
};

const supported =
  typeof navigator !== "undefined" && typeof navigator.vibrate === "function";

let enabled = true;

/** Fire a named haptic pattern. No-ops where vibration is unsupported or disabled. */
export function haptic(kind: HapticKind): void {
  if (!supported || !enabled) return;
  try {
    navigator.vibrate(PATTERNS[kind]);
  } catch {
    /* some browsers throw if called without a user gesture — ignore */
  }
}

export function hapticSupported(): boolean {
  return supported;
}

/** Lets a future settings toggle silence all haptics globally. */
export function setHapticsEnabled(value: boolean): void {
  enabled = value;
}
