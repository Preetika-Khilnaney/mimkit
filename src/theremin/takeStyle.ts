// Pure helpers for telling theremin takes apart from other audio clips.

export const TAKE_LABEL_PREFIX = "Theremin take";
/** Accent colour for take clips on the audio track (ordinary audio clips use #1f3a2c). */
export const TAKE_CLIP_BG = "#6a2f6f";
export const TAKE_WAVE_COLOR = "#ffb4f0";
export const AUDIO_CLIP_BG = "#1f3a2c";
export const AUDIO_WAVE_COLOR = "#7be0a4";

export function isTakeLabel(label: string): boolean {
  return label.startsWith(TAKE_LABEL_PREFIX);
}
