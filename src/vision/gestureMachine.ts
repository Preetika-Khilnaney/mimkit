import type { CommandName } from "../app/commands";
import type { HandFrame } from "./types";

// Pure gesture state machine (no DOM). See design.md "Gesture state machine".

export type Mode = "edit" | "scrub" | "theremin" | "airtext" | "exporting";

/** Commands the machine can emit. `enterScrub` switches to the continuous scrub mode. */
export type GestureCommand = CommandName | "enterScrub" | "stopTheremin";

export type GestureOptions = {
  /** Minimum recognition score; hands below it are ignored. Default 0.6. */
  scoreThreshold?: number;
  /** Dwell for ordinary one-hand gestures. Default 400 ms. */
  dwellMs?: number;
  /** A differing label must persist this long before it replaces the pending one. Default 100 ms. */
  flickerMs?: number;
  /** Cooldown is cleared once no hands are seen for longer than this. Default 200 ms. */
  noHandsResetMs?: number;
};

export type GestureOutput = {
  /** Commands fired on this frame (usually empty, rarely more than one). */
  commands: GestureCommand[];
  /** Dwell progress 0–1 for the HUD ring. */
  progress: number;
  /** Current gesture label being tracked, or null. */
  gesture: string | null;
  /** 0 normally; 1 once the ILoveYou hold passes the air-text stage (ring changes colour). */
  stage: 0 | 1;
  mode: Mode;
};

export type GestureMachine = {
  update(frame: HandFrame): GestureOutput;
  setMode(mode: Mode): void;
  getMode(): Mode;
  reset(): void;
};

type Rule = {
  command: GestureCommand;
  dwell: number;
  /** Two-stage hold: releasing after `stageAt` but before `dwell` fires `releaseCommand`. */
  twoStage?: { stageAt: number; releaseCommand: GestureCommand };
};

const BOTH_DWELL = 600;
const SCRUB_DWELL = 150;
const ILY_STAGE = 600;
const ILY_EXPORT = 1500;

function editRules(dwell: number): Record<string, Rule> {
  return {
    "Open_Palm:1": { command: "playPause", dwell },
    "Closed_Fist:1": { command: "dropSelected", dwell },
    "Closed_Fist:2": { command: "rippleDelete", dwell: BOTH_DWELL },
    "Thumb_Up:1": { command: "nextBinItem", dwell },
    "Thumb_Down:1": { command: "undo", dwell },
    "Victory:1": { command: "split", dwell },
    "Pointing_Up:1": { command: "enterScrub", dwell: SCRUB_DWELL },
    "Open_Palm:2": { command: "enterTheremin", dwell: BOTH_DWELL },
    "ILoveYou:1": {
      command: "export",
      dwell: ILY_EXPORT,
      twoStage: { stageAt: ILY_STAGE, releaseCommand: "enterAirText" },
    },
    "ILoveYou:2": { command: "toggleHelp", dwell: BOTH_DWELL },
  };
}

/** In Theremin mode the only gesture is both fists, which stops (or cancels) the take. */
function thereminRules(): Record<string, Rule> {
  return { "Closed_Fist:2": { command: "stopTheremin", dwell: BOTH_DWELL } };
}

type Pending = { key: string | null; since: number; lastSeen: number };

export function createGestureMachine(opts: GestureOptions = {}): GestureMachine {
  const threshold = opts.scoreThreshold ?? 0.6;
  const flickerMs = opts.flickerMs ?? 100;
  const noHandsResetMs = opts.noHandsResetMs ?? 200;
  const editSet = editRules(opts.dwellMs ?? 400);
  const thereminSet = thereminRules();

  let mode: Mode = "edit";
  let pending: Pending | null = null;
  let candidate: { key: string | null; since: number } | null = null;
  let lastFired: string | null = null;
  let noHandsSince: number | null = null;

  function ruleFor(key: string | null): Rule | undefined {
    if (!key) return undefined;
    if (mode === "edit") return editSet[key];
    if (mode === "theremin") return thereminSet[key];
    return undefined;
  }

  function observedKey(frame: HandFrame): string | null {
    const hands = frame.hands.filter((h) => h.score >= threshold);
    if (hands.length === 0) return null;
    const g = hands[0].gesture;
    if (!g || g === "None") return null;
    // Two hands count only when they agree; two-hand rule then suppresses the one-hand rule.
    if (hands.length >= 2) return hands[1].gesture === g ? `${g}:2` : null;
    return `${g}:1`;
  }

  /** Called when `pending` is replaced; fires a release command for a two-stage hold. */
  function onLeave(p: Pending, out: GestureCommand[]): void {
    const rule = ruleFor(p.key);
    if (!rule?.twoStage || lastFired === p.key) return;
    const held = p.lastSeen - p.since;
    if (held >= rule.twoStage.stageAt && held < rule.dwell) out.push(rule.twoStage.releaseCommand);
  }

  function reset(): void {
    pending = null;
    candidate = null;
    lastFired = null;
    noHandsSince = null;
  }

  return {
    getMode: () => mode,
    reset,
    setMode(next) {
      if (next === mode) return;
      mode = next;
      reset();
    },
    update(frame) {
      const t = frame.t;
      const commands: GestureCommand[] = [];
      const key = observedKey(frame);

      if (key === null && frame.hands.every((h) => h.score < threshold)) {
        noHandsSince ??= t;
        if (t - noHandsSince > noHandsResetMs) lastFired = null;
      } else {
        noHandsSince = null;
      }

      if (!pending || pending.key === null) {
        if (!pending || key !== null) {
          pending = { key, since: t, lastSeen: t };
          if (key !== null && key !== lastFired) lastFired = null;
        }
        candidate = null;
      } else if (key === pending.key) {
        pending.lastSeen = t;
        candidate = null;
      } else {
        if (!candidate || candidate.key !== key) candidate = { key, since: t };
        if (t - candidate.since >= flickerMs) {
          onLeave(pending, commands);
          if (key !== null) lastFired = null;
          pending = { key, since: candidate.since, lastSeen: t };
          candidate = null;
        }
      }

      let progress = 0;
      let stage: 0 | 1 = 0;
      const rule = pending ? ruleFor(pending.key) : undefined;
      if (pending && rule) {
        if (lastFired !== pending.key) {
          const held = t - pending.since;
          if (rule.twoStage && held >= rule.twoStage.stageAt) {
            stage = 1;
            progress = Math.min(1, (held - rule.twoStage.stageAt) / (rule.dwell - rule.twoStage.stageAt));
          } else {
            const first = rule.twoStage ? rule.twoStage.stageAt : rule.dwell;
            progress = Math.min(1, held / first);
          }
          if (held >= rule.dwell) {
            commands.push(rule.command);
            lastFired = pending.key;
            progress = 0;
            stage = 0;
          }
        }
      }

      const gesture = pending?.key ? pending.key.split(":")[0] : null;
      return { commands, progress, gesture, stage, mode };
    },
  };
}
