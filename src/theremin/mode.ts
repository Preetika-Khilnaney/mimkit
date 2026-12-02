import { register, setCommandGate } from "../app/commands";
import type { Store } from "../app/store";
import { duration } from "../timeline/model";
import type { HandFrame } from "../vision/types";
import {
  DEFAULT_SETTINGS,
  DEFAULT_VOLUME,
  createSnapper,
  createThereminMapper,
  rawSemitones,
  semitonesToFreq,
  type ControlPoint,
  type ThereminSettings,
} from "./mapping";
import { buildThereminGraph } from "./synth";

// Theremin mode controller. See design.md "Mode controller".

export const COUNTDOWN_SECONDS = 3;
/** Req 1.5: no hands for longer than this during a take stops it. */
export const NO_HANDS_TIMEOUT_MS = 2000;
const WATCHDOG_MS = 250;
const SYNTH_TEARDOWN_MS = 300;
/** Usable band of the frame (mapping.ts `usable`), so the mouse reaches the full range. */
const BAND_LO = 0.1;
const BAND_SPAN = 0.8;

export type ThereminPhase = "idle" | "countdown" | "recording";
/** `hands` = camera frames; `mouse` = keyboard-fallback (M key), mouse Y is pitch. */
export type ThereminSource = "hands" | "mouse";
export type StopReason = "gesture" | "key" | "end" | "noHands";

/**
 * Hook for the take recorder (task 5). The controller calls these in order:
 * `start` once, `point` for every control update during the take, `stop` once.
 * A take cancelled during the countdown never calls any of them.
 */
export type TakeHooks = {
  start(info: { timelineTime: number; settings: ThereminSettings }): void;
  point(p: ControlPoint): void;
  /** `endTime` is the timeline time when the take ended. May start async work. */
  stop(info: { reason: StopReason; endTime: number }): void;
};

/** The subset of ThereminGraph the controller needs. */
export type LiveSynth = {
  readonly output: AudioNode;
  readonly analyser?: AnalyserNode;
  setControls(c: { freq: number; vol: number; vibrato: number }): void;
  fadeOut(): void;
  start(): void;
  dispose(): void;
};

export type ThereminSnapshot = {
  phase: ThereminPhase;
  source: ThereminSource;
  /** 3, 2, 1 during the countdown, else null. */
  countdown: number | null;
  /** Latest control values, for the UI (pitch guide, volume bar). */
  point: ControlPoint | null;
};

export type ThereminDeps = {
  store: Store;
  engine: { play(): void; pause(): void; isPlaying(): boolean };
  /** Set the gain of the video elements' own audio (1 = normal). */
  setVideoGain(gain: number): void;
  /** Where live audio is connected (default: nothing; see `createLiveSynth`). */
  createSynth(settings: ThereminSettings): LiveSynth;
  getSettings?: () => ThereminSettings;
  hooks?: TakeHooks;
  hint?: (text: string) => void;
  /** Milliseconds clock, injectable for tests. */
  now?: () => number;
};

export type ThereminController = {
  readonly phase: ThereminPhase;
  /** Enter the mode and start the countdown. No-op unless idle and in Edit mode. */
  enter(source: ThereminSource): void;
  /** Stop the take (or cancel the countdown). No-op when idle. */
  stop(reason?: StopReason): void;
  /** M key: enter if idle, otherwise stop. */
  toggle(): void;
  /** Feed camera frames; ignored unless active in `hands` mode. */
  handleFrame(frame: HandFrame): void;
  /** Mouse Y as a 0..1 fraction of the preview height, or null when the pointer left. */
  setMouseY(fraction: number | null): void;
  /** Live-graph analyser for the scope (task 6); null when idle. */
  getAnalyser(): AnalyserNode | null;
  getSnapshot(): ThereminSnapshot;
  subscribe(listener: (s: ThereminSnapshot) => void): () => void;
  /** Clear timers and listeners (tests). */
  dispose(): void;
};

export function createThereminController(deps: ThereminDeps): ThereminController {
  const { store, engine } = deps;
  const now = deps.now ?? (() => performance.now());
  const hooks = deps.hooks;

  let phase: ThereminPhase = "idle";
  let source: ThereminSource = "hands";
  let countdown: number | null = null;
  let point: ControlPoint | null = null;
  let synth: LiveSynth | null = null;
  let settings: ThereminSettings = DEFAULT_SETTINGS;
  let mapper = createThereminMapper(settings);
  let snapper = createSnapper(settings);
  let mouseY: number | null = null;
  let lastHandsAt = 0;
  let countdownTimer: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setInterval> | undefined;
  const listeners = new Set<(s: ThereminSnapshot) => void>();

  const snapshot = (): ThereminSnapshot => ({ phase, source, countdown, point });
  const emit = () => {
    const s = snapshot();
    for (const l of [...listeners]) l(s);
  };

  function playhead(): number {
    return store.getState().playhead;
  }

  /** Apply a control point to the live synth and, during a take, to the recorder. */
  function apply(p: ControlPoint, audible: boolean): void {
    point = p;
    if (synth) {
      if (audible) synth.setControls(p);
      else synth.fadeOut();
    }
    if (phase === "recording") hooks?.point(p);
    emit();
  }

  function mouseControls(t: number): ControlPoint {
    if (mouseY === null) {
      return { t, freq: point?.freq ?? semitonesToFreq(settings.root, 0), vol: 0, vibrato: 0 };
    }
    const y = BAND_LO + BAND_SPAN * mouseY;
    const freq = semitonesToFreq(settings.root, snapper.snap(rawSemitones(y, settings.rangeSemitones)));
    return { t, freq, vol: DEFAULT_VOLUME, vibrato: 0 };
  }

  function clearTimers(): void {
    if (countdownTimer !== undefined) clearTimeout(countdownTimer);
    if (watchdog !== undefined) clearInterval(watchdog);
    countdownTimer = undefined;
    watchdog = undefined;
  }

  function teardownSynth(): void {
    const s = synth;
    synth = null;
    if (!s) return;
    s.fadeOut();
    setTimeout(() => s.dispose(), SYNTH_TEARDOWN_MS);
  }

  function finish(): void {
    clearTimers();
    teardownSynth();
    phase = "idle";
    countdown = null;
    point = null;
    store.set({ mode: "edit" });
    emit();
  }

  function beginRecording(): void {
    countdownTimer = undefined;
    countdown = null;
    if (engine.isPlaying()) engine.pause();
    engine.play();
    if (!engine.isPlaying()) {
      // Nothing to play over (empty timeline).
      deps.hint?.("Add a video clip to the timeline first.");
      finish();
      return;
    }
    phase = "recording";
    lastHandsAt = now();
    deps.setVideoGain(settings.videoDuck);
    hooks?.start({ timelineTime: playhead(), settings });
    watchdog = setInterval(checkNoHands, WATCHDOG_MS);
    // A mouse held still still gives the recorder a starting point.
    if (source === "mouse") apply(mouseControls(playhead()), mouseY !== null);
    else emit();
  }

  function tickCountdown(): void {
    if (phase !== "countdown" || countdown === null) return;
    if (countdown <= 1) {
      beginRecording();
      return;
    }
    countdown -= 1;
    emit();
    countdownTimer = setTimeout(tickCountdown, 1000);
  }

  function checkNoHands(): void {
    if (phase === "recording" && source === "hands" && now() - lastHandsAt > NO_HANDS_TIMEOUT_MS) {
      stop("noHands");
    }
  }

  function stop(reason: StopReason = "gesture"): void {
    if (phase === "idle") return;
    if (phase === "countdown") {
      finish(); // cancelled before recording: nothing to keep
      return;
    }
    const endTime = playhead();
    engine.pause();
    deps.setVideoGain(1);
    clearTimers();
    phase = "idle";
    hooks?.stop({ reason, endTime });
    finish();
  }

  // End of timeline: the engine pauses itself and the store notifies.
  const unsubscribe = store.subscribe(() => {
    if (phase === "recording" && !engine.isPlaying()) stop("end");
  });

  const api: ThereminController = {
    get phase() {
      return phase;
    },
    enter(src) {
      if (phase !== "idle" || store.getState().mode !== "edit") return;
      if (duration(store.getState().project) <= 0) {
        deps.hint?.("Add a video clip to the timeline first.");
        return;
      }
      source = src;
      settings = deps.getSettings?.() ?? DEFAULT_SETTINGS;
      mapper = createThereminMapper(settings);
      snapper = createSnapper(settings);
      mouseY = null;
      point = null;
      synth = deps.createSynth(settings);
      synth.start();
      phase = "countdown";
      countdown = COUNTDOWN_SECONDS;
      store.set({ mode: "theremin" });
      emit();
      countdownTimer = setTimeout(tickCountdown, 1000);
    },
    stop,
    toggle() {
      if (phase === "idle") api.enter("mouse");
      else stop("key");
    },
    handleFrame(frame) {
      if (phase === "idle" || source !== "hands") return;
      if (frame.hands.length > 0) lastHandsAt = now();
      else checkNoHands();
      if (api.phase === "idle") return; // checkNoHands may have stopped the take
      const p = mapper.map(frame, playhead());
      apply(p, mapper.rightVisible);
    },
    setMouseY(fraction) {
      if (phase === "idle" || source !== "mouse") return;
      mouseY = fraction === null ? null : Math.min(1, Math.max(0, fraction));
      apply(mouseControls(playhead()), mouseY !== null);
    },
    getAnalyser: () => synth?.analyser ?? null,
    getSnapshot: snapshot,
    subscribe(l) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    dispose() {
      clearTimers();
      unsubscribe();
      listeners.clear();
    },
  };
  return api;
}

// ---- Browser wiring ----

/** Real live synth on `ctx`, connected straight to the speakers. */
export function createLiveSynth(ctx: AudioContext, settings: ThereminSettings): LiveSynth {
  void ctx.resume();
  const graph = buildThereminGraph(ctx, settings, { analyser: true });
  graph.output.connect(ctx.destination);
  return graph;
}

function isTypingTarget(t: EventTarget | null): boolean {
  const tag = (t as { tagName?: string } | null)?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export type ThereminWiring = {
  engine: { play(): void; pause(): void; isPlaying(): boolean; audioContext: AudioContext; videoGain: GainNode };
  store: Store;
  /** Element whose height maps to pitch in the mouse fallback (the camera preview). */
  pointerTarget?: HTMLElement | null;
  hooks?: TakeHooks;
  getSettings?: () => ThereminSettings;
  hint?: (text: string) => void;
};

/**
 * Create the controller, register `enterTheremin` / `stopTheremin`, install the `M` key
 * and mouse fallback, and veto every other command while the mode is active (Req 1.7).
 */
export function initThereminMode(w: ThereminWiring): ThereminController {
  const ctx = w.engine.audioContext;
  const controller = createThereminController({
    store: w.store,
    engine: w.engine,
    setVideoGain: (g) => w.engine.videoGain.gain.setTargetAtTime(g, ctx.currentTime, 0.05),
    createSynth: (s) => createLiveSynth(ctx, s),
    getSettings: w.getSettings,
    hooks: w.hooks,
    hint: w.hint,
  });

  register("enterTheremin", () => controller.enter("hands"));
  register("stopTheremin", () => controller.stop("gesture"));
  setCommandGate((name) => w.store.getState().mode !== "theremin" || name === "stopTheremin");

  window.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
    if (e.key.toLowerCase() !== "m") return;
    e.preventDefault();
    controller.toggle();
  });

  const target = w.pointerTarget;
  if (target) {
    target.addEventListener("mousemove", (e) => {
      const r = target.getBoundingClientRect();
      if (r.height > 0) controller.setMouseY((e.clientY - r.top) / r.height);
    });
    target.addEventListener("mouseleave", () => controller.setMouseY(null));
  }
  return controller;
}
