import { register } from "../app/commands";
import { store, type Mode } from "../app/store";
import type { GestureOutput } from "../vision/gestureMachine";

export const MODE_LABELS: Record<Mode, string> = {
  edit: "Edit",
  scrub: "Scrub",
  theremin: "Theremin",
  airtext: "Air text",
  exporting: "Exporting",
};

export const GESTURE_LABELS: Record<string, string> = {
  Open_Palm: "Open palm",
  Closed_Fist: "Fist",
  Thumb_Up: "Thumb up",
  Thumb_Down: "Thumb down",
  Victory: "Victory",
  Pointing_Up: "Point up",
  ILoveYou: "I love you",
};

/** Cheat sheet rows, mirroring the gesture table in design.md. */
export const CHEAT_SHEET: { gesture: string; hands: string; action: string }[] = [
  { gesture: "Open palm", hands: "One hand", action: "Play / pause" },
  { gesture: "Fist", hands: "One hand", action: "Drop selected clip on timeline" },
  { gesture: "Fist", hands: "Both hands", action: "Ripple delete" },
  { gesture: "Thumb up", hands: "One hand", action: "Next bin item" },
  { gesture: "Thumb down", hands: "One hand", action: "Undo" },
  { gesture: "Victory", hands: "One hand", action: "Split at playhead" },
  { gesture: "Point up", hands: "One hand", action: "Scrub (move finger left/right)" },
  { gesture: "Open palm", hands: "Both hands", action: "Theremin mode" },
  { gesture: "I love you", hands: "One hand", action: "Air text (release), or hold longer to export" },
  { gesture: "I love you", hands: "Both hands", action: "Show / hide this help" },
];

export const RING_COLOR = "#4cc2ff";
export const RING_COLOR_STAGE1 = "#ffb74d";

export type HudView = {
  modeText: string;
  gestureText: string;
  /** Ring fill 0–1. */
  progress: number;
  ringColor: string;
  hint: string;
};

/** Pure mapping from machine output + mode to what the HUD shows. */
export function hudView(out: GestureOutput | null, mode: Mode): HudView {
  const gestureText = out?.gesture ? (GESTURE_LABELS[out.gesture] ?? out.gesture) : "–";
  const stage = out?.stage ?? 0;
  let hint = "";
  if (mode === "exporting") hint = "Exporting… editing is locked";
  else if (stage === 1) hint = "Release for air text, keep holding to export";
  else if (mode === "scrub") hint = "Move your finger to scrub. Lower your hand to exit";
  else if (out?.gesture && out.progress > 0) hint = "Hold steady…";
  else hint = "Press ? for help";
  return {
    modeText: MODE_LABELS[mode],
    gestureText,
    progress: out?.progress ?? 0,
    ringColor: stage === 1 ? RING_COLOR_STAGE1 : RING_COLOR,
    hint,
  };
}

export type Hud = {
  update(out: GestureOutput | null): void;
  toggleHelp(): void;
};

/** Wire the HUD elements and the help overlay. Safe to call when elements are missing. */
export function initHud(): Hud {
  const modeEl = document.getElementById("hud-mode");
  const gestureEl = document.getElementById("hud-gesture");
  const hintEl = document.getElementById("hud-hint");
  const ringEl = document.getElementById("hud-ring");
  const helpEl = document.getElementById("help-overlay");

  if (helpEl && !helpEl.querySelector("table")) {
    const rows = CHEAT_SHEET.map(
      (r) => `<tr><td>${r.gesture}</td><td>${r.hands}</td><td>${r.action}</td></tr>`,
    ).join("");
    helpEl.innerHTML =
      `<div class="help-card"><h2>Gestures</h2>` +
      `<table><thead><tr><th>Gesture</th><th>Hands</th><th>Action</th></tr></thead><tbody>${rows}</tbody></table>` +
      `<p>Keys: Space play, Enter drop, Tab next, S split, Delete ripple delete, Ctrl/Cmd+Z undo, E export, ? help</p>` +
      `<p>Press ? or show both “I love you” hands to close.</p></div>`;
  }

  let last: GestureOutput | null = null;

  function render(): void {
    const v = hudView(last, store.getState().mode);
    if (modeEl) modeEl.textContent = v.modeText;
    if (gestureEl) gestureEl.textContent = v.gestureText;
    if (hintEl) hintEl.textContent = v.hint;
    if (ringEl) {
      const deg = Math.round(v.progress * 360);
      ringEl.style.background = `conic-gradient(${v.ringColor} ${deg}deg, #3a3f49 0deg)`;
    }
  }

  function toggleHelp(): void {
    if (helpEl) helpEl.toggleAttribute("hidden");
  }

  register("toggleHelp", toggleHelp);
  store.subscribe(render);
  render();

  return {
    toggleHelp,
    update(out) {
      last = out;
      render();
    },
  };
}
