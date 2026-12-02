import type { Store } from "../app/store";
import { addAudioClip, type AudioClip } from "../timeline/model";
import type { ControlPoint, ThereminSettings } from "./mapping";
import type { StopReason, TakeHooks } from "./mode";
import { REVERB_SECONDS, buildThereminGraph, VIBRATO_DEPTH } from "./synth";

// Take recorder. See design.md "Recorder". Records control points against timeline
// time and renders them offline with the same synth graph used live.

export const MIN_TAKE_SECONDS = 0.5;
export const RENDER_SAMPLE_RATE = 48000;
/** Extra seconds rendered after the take so echo/reverb ring out. */
export const TAIL_SECONDS = REVERB_SECONDS;
/** Time to fade to silence at the end of the performance. */
const END_FADE_S = 0.05;

// ---- Pure logic (unit-tested in task 5.2) ----

/** Length of the take in seconds (never negative). */
export function takeDuration(takeStart: number, endTime: number): number {
  return Math.max(0, endTime - takeStart);
}

/** Req 5.6: takes shorter than 0.5 s are discarded. */
export function isTooShort(duration: number): boolean {
  return !(duration >= MIN_TAKE_SECONDS);
}

/**
 * Re-stamp points relative to the take start, clamped to [0, duration], sorted by time.
 * Points before the start are dropped except the latest one, which is moved to 0 so the
 * render starts with the right pitch.
 */
export function relativePoints(points: readonly ControlPoint[], takeStart: number, duration: number): ControlPoint[] {
  const out: ControlPoint[] = [];
  for (const p of points) {
    const t = p.t - takeStart;
    if (t > duration) continue;
    if (t < 0) {
      out.length = 0;
      out.push({ ...p, t: 0 });
      continue;
    }
    out.push({ ...p, t });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Length in samples of the offline render: take + tail. */
export function renderLength(duration: number, sampleRate = RENDER_SAMPLE_RATE): number {
  return Math.ceil((duration + TAIL_SECONDS) * sampleRate);
}

/** Clip placed at the timeline position where recording began (Req 5.1). */
export function buildTakeClip(args: { id: string; bufferId: string; takeStart: number; bufferDuration: number; n: number }): AudioClip {
  return {
    id: args.id,
    bufferId: args.bufferId,
    start: args.takeStart,
    inPoint: 0,
    outPoint: args.bufferDuration,
    label: `Theremin take ${args.n}`,
  };
}

// ---- Offline render ----

/** Render control points (relative times) to a stereo buffer with a tail. Req 6.2: theremin only. */
export async function renderTake(
  points: readonly ControlPoint[],
  settings: ThereminSettings,
  duration: number,
): Promise<AudioBuffer> {
  const off = new OfflineAudioContext(2, renderLength(duration), RENDER_SAMPLE_RATE);
  const graph = buildThereminGraph(off, settings);
  graph.output.connect(off.destination);
  const { osc, lfoGain, ampGain } = graph;

  const first = points[0];
  if (first) {
    osc.frequency.setValueAtTime(first.freq, 0);
    lfoGain.gain.setValueAtTime(first.freq * VIBRATO_DEPTH * first.vibrato, 0);
    ampGain.gain.setValueAtTime(first.vol, 0);
  }
  for (const p of points) {
    osc.frequency.linearRampToValueAtTime(p.freq, p.t);
    lfoGain.gain.linearRampToValueAtTime(p.freq * VIBRATO_DEPTH * p.vibrato, p.t);
    ampGain.gain.linearRampToValueAtTime(p.vol, p.t);
  }
  const end = Math.max(duration, points[points.length - 1]?.t ?? 0);
  ampGain.gain.linearRampToValueAtTime(0, end + END_FADE_S);

  graph.start(0);
  return off.startRendering();
}

// ---- Recorder ----

export type RecorderDeps = {
  store: Store;
  /** Where rendered buffers are registered (the playback engine's `registry.audio`). */
  audioRegistry: Map<string, AudioBuffer>;
  hint?: (text: string) => void;
  /** Injectable for tests. */
  render?: (points: readonly ControlPoint[], settings: ThereminSettings, duration: number) => Promise<AudioBuffer>;
  newId?: (prefix: string) => string;
};

export type TakeRecorder = TakeHooks & {
  /** Re-run the render of the last take that failed. Resolves true if a clip was added. */
  retry(): Promise<boolean>;
  hasPendingRetry(): boolean;
  /** Resolves when any in-flight render has finished (tests). */
  idle(): Promise<void>;
};

type PendingTake = { points: ControlPoint[]; settings: ThereminSettings; takeStart: number; duration: number };

export function createTakeRecorder(deps: RecorderDeps): TakeRecorder {
  const render = deps.render ?? renderTake;
  let counter = 0;
  let idSeq = 0;
  const newId = deps.newId ?? ((prefix: string) => `${prefix}-${Date.now().toString(36)}-${(idSeq++).toString(36)}`);

  let takeStart = 0;
  let settings: ThereminSettings | null = null;
  let points: ControlPoint[] = [];
  let recording = false;
  let pending: PendingTake | null = null;
  let inflight: Promise<unknown> = Promise.resolve();

  async function finishTake(take: PendingTake): Promise<boolean> {
    let buffer: AudioBuffer;
    try {
      buffer = await render(relativePoints(take.points, take.takeStart, take.duration), take.settings, take.duration);
    } catch {
      pending = take; // keep the control points for retry
      deps.hint?.("Theremin render failed. Press R to retry.");
      return false;
    }
    pending = null;
    counter += 1;
    const bufferId = newId("theremin");
    deps.audioRegistry.set(bufferId, buffer);
    const clip = buildTakeClip({
      id: newId("a"),
      bufferId,
      takeStart: take.takeStart,
      bufferDuration: buffer.duration,
      n: counter,
    });
    // One commit = one undo step (Req 5.4).
    deps.store.commit(addAudioClip(deps.store.getState().project, clip), clip.label);
    return true;
  }

  return {
    start(info) {
      takeStart = info.timelineTime;
      settings = info.settings;
      points = [];
      recording = true;
    },
    point(p) {
      if (recording) points.push(p);
    },
    stop(info: { reason: StopReason; endTime: number }) {
      if (!recording || !settings) return;
      recording = false;
      const duration = takeDuration(takeStart, info.endTime);
      if (isTooShort(duration)) {
        deps.hint?.("Take too short (under 0.5 s), discarded.");
        return;
      }
      const take: PendingTake = { points, settings, takeStart, duration };
      points = [];
      inflight = finishTake(take);
    },
    async retry() {
      if (!pending) return false;
      const ok = await (inflight = finishTake(pending));
      return ok;
    },
    hasPendingRetry: () => pending !== null,
    async idle() {
      await inflight;
    },
  };
}
