import type { ThereminSettings } from "./mapping";

export const VIBRATO_RATE_HZ = 5.5;
/** Vibrato depth in Hz = freq * VIBRATO_DEPTH * vibrato (about +-15 cents at full). */
export const VIBRATO_DEPTH = 0.009;
export const FREQ_TIME_CONSTANT = 0.03;
export const VOLUME_TIME_CONSTANT = 0.02;
export const FADE_TIME_CONSTANT = 0.03;
export const ECHO_DELAY_S = 0.28;
export const ECHO_FEEDBACK = 0.35;
export const ECHO_WET = 0.3;
export const REVERB_WET = 0.25;
export const REVERB_SECONDS = 2.5;
const FILTER_HZ = { warm: 1800, bright: 3500 } as const;
const OSC_TYPE = { classic: "sine", warm: "triangle", bright: "sawtooth" } as const;
const INITIAL_FREQ = 110;

export type ThereminGraph = {
  /** Connect this to ctx.destination (offline) or a bus (live). */
  readonly output: GainNode;
  readonly osc: OscillatorNode;
  readonly lfo: OscillatorNode;
  /** Vibrato depth in Hz, added to osc.frequency. */
  readonly lfoGain: GainNode;
  /** Volume. */
  readonly ampGain: GainNode;
  /** Only present when requested with `{ analyser: true }` (live graph). */
  readonly analyser?: AnalyserNode;
  /** Smoothly move to a new control state (live use). */
  setControls(c: { freq: number; vol: number; vibrato: number }, when?: number): void;
  /** Fade to silence (right hand lost). Frequency is left untouched. */
  fadeOut(when?: number): void;
  /** Start the oscillators. Call once. */
  start(when?: number): void;
  /** Stop and disconnect everything. */
  dispose(): void;
};

/** Stereo noise with exponential decay. Generated in code, no audio files. */
export function createReverbImpulse(ctx: BaseAudioContext, seconds = REVERB_SECONDS): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buf = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp((-6.9 * i) / length);
    }
  }
  return buf;
}

/**
 * Build the theremin voice on any BaseAudioContext, so the live graph and the
 * offline take render share one implementation. The returned graph is not connected
 * to anything: connect `output` yourself.
 */
export function buildThereminGraph(
  ctx: BaseAudioContext,
  settings: ThereminSettings,
  opts: { analyser?: boolean } = {},
): ThereminGraph {
  const osc = ctx.createOscillator();
  osc.type = OSC_TYPE[settings.tone];
  osc.frequency.value = INITIAL_FREQ;

  const lfo = ctx.createOscillator();
  lfo.type = "sine";
  lfo.frequency.value = VIBRATO_RATE_HZ;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 0;
  lfo.connect(lfoGain);
  lfoGain.connect(osc.frequency);

  const ampGain = ctx.createGain();
  ampGain.gain.value = 0;

  const nodes: AudioNode[] = [osc, lfo, lfoGain, ampGain];

  if (settings.tone === "classic") {
    osc.connect(ampGain);
  } else {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = FILTER_HZ[settings.tone];
    osc.connect(filter);
    filter.connect(ampGain);
    nodes.push(filter);
  }

  const output = ctx.createGain();
  output.gain.value = 1;
  nodes.push(output);
  ampGain.connect(output); // dry

  if (settings.echo) {
    const delay = ctx.createDelay(1);
    delay.delayTime.value = ECHO_DELAY_S;
    const feedback = ctx.createGain();
    feedback.gain.value = ECHO_FEEDBACK;
    const wet = ctx.createGain();
    wet.gain.value = ECHO_WET;
    ampGain.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);
    wet.connect(output);
    nodes.push(delay, feedback, wet);
  }

  if (settings.reverb) {
    const conv = ctx.createConvolver();
    conv.buffer = createReverbImpulse(ctx);
    const wet = ctx.createGain();
    wet.gain.value = REVERB_WET;
    ampGain.connect(conv);
    conv.connect(wet);
    wet.connect(output);
    nodes.push(conv, wet);
  }

  let analyser: AnalyserNode | undefined;
  if (opts.analyser) {
    analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    output.connect(analyser);
    nodes.push(analyser);
  }

  return {
    output,
    osc,
    lfo,
    lfoGain,
    ampGain,
    analyser,
    setControls({ freq, vol, vibrato }, when = ctx.currentTime) {
      osc.frequency.setTargetAtTime(freq, when, FREQ_TIME_CONSTANT);
      lfoGain.gain.setTargetAtTime(freq * VIBRATO_DEPTH * vibrato, when, FREQ_TIME_CONSTANT);
      ampGain.gain.setTargetAtTime(vol, when, VOLUME_TIME_CONSTANT);
    },
    fadeOut(when = ctx.currentTime) {
      ampGain.gain.setTargetAtTime(0, when, FADE_TIME_CONSTANT);
    },
    start(when = 0) {
      osc.start(when);
      lfo.start(when);
    },
    dispose() {
      try {
        osc.stop();
        lfo.stop();
      } catch {
        /* not started or already stopped */
      }
      for (const n of nodes) n.disconnect();
    },
  };
}
