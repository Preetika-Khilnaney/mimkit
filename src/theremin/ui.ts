import type { Store } from "../app/store";
import {
  DEFAULT_SETTINGS,
  noteName,
  scaleNoteFrequencies,
  type ScaleName,
  type ThereminSettings,
} from "./mapping";
import type { ThereminController, ThereminSnapshot } from "./mode";

// Theremin UI: pitch guide, volume bar, scope, recording badge, settings popover.
// See design.md "UI". Pure helpers first (unit-tested), DOM wiring below.

export const SETTINGS_KEY = "mimkit.theremin.settings";

const SCALES: readonly ScaleName[] = ["minorPentatonic", "major", "naturalMinor", "free"];
const TONES: readonly ThereminSettings["tone"][] = ["classic", "warm", "bright"];
export const SCALE_LABELS: Record<ScaleName, string> = {
  minorPentatonic: "Minor pentatonic",
  major: "Major",
  naturalMinor: "Natural minor",
  free: "Free (no snapping)",
};
export const TONE_LABELS: Record<ThereminSettings["tone"], string> = {
  classic: "Classic",
  warm: "Warm",
  bright: "Bright",
};

// ---- Pure helpers ----

/** Validate unknown data (e.g. parsed localStorage JSON); invalid fields fall back to defaults. */
export function sanitizeSettings(raw: unknown): ThereminSettings {
  const d = DEFAULT_SETTINGS;
  if (typeof raw !== "object" || raw === null) return { ...d };
  const r = raw as Record<string, unknown>;
  const duck = typeof r.videoDuck === "number" && Number.isFinite(r.videoDuck) ? r.videoDuck : d.videoDuck;
  return {
    ...d,
    scale: SCALES.includes(r.scale as ScaleName) ? (r.scale as ScaleName) : d.scale,
    tone: TONES.includes(r.tone as ThereminSettings["tone"]) ? (r.tone as ThereminSettings["tone"]) : d.tone,
    echo: typeof r.echo === "boolean" ? r.echo : d.echo,
    reverb: typeof r.reverb === "boolean" ? r.reverb : d.reverb,
    videoDuck: Math.min(1, Math.max(0, duck)),
  };
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // access itself can throw (privacy mode)
  }
}

/** Load saved settings; any failure (no storage, bad JSON) yields defaults. */
export function loadSettings(storage: StorageLike | null = defaultStorage()): ThereminSettings {
  try {
    const text = storage?.getItem(SETTINGS_KEY);
    if (text) return sanitizeSettings(JSON.parse(text));
  } catch {
    /* fall through to defaults */
  }
  return { ...DEFAULT_SETTINGS };
}

/** Save settings; returns false if storage is unavailable or full. */
export function saveSettings(s: ThereminSettings, storage: StorageLike | null = defaultStorage()): boolean {
  try {
    if (!storage) return false;
    storage.setItem(SETTINGS_KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

export type SettingsHolder = {
  get(): ThereminSettings;
  set(patch: Partial<ThereminSettings>): void;
};

/** Settings kept in memory and persisted on every change. Pass `get` as the controller's getSettings. */
export function createSettingsHolder(storage: StorageLike | null = defaultStorage()): SettingsHolder {
  let current = loadSettings(storage);
  return {
    get: () => current,
    set(patch) {
      current = sanitizeSettings({ ...current, ...patch });
      saveSettings(current, storage);
    },
  };
}

/** Vertical position 0 (top, highest note) .. 1 (bottom, root) of `freq` within the settings' range. */
export function freqToFraction(freq: number, s: ThereminSettings): number {
  if (!(freq > 0)) return 1;
  const semis = 12 * Math.log2(freq / 440) + 69 - s.root;
  return Math.min(1, Math.max(0, 1 - semis / s.rangeSemitones));
}

/** Guide lines: every scale note, or every octave of the root for the free scale. */
export function guideLines(s: ThereminSettings): { y: number; label: string | null }[] {
  const freqs: number[] = [];
  if (s.scale === "free") {
    for (let o = 0; o <= s.rangeSemitones; o += 12) freqs.push(440 * 2 ** ((s.root + o - 69) / 12));
  } else {
    freqs.push(...scaleNoteFrequencies(s));
  }
  return freqs.map((f) => {
    const midi = Math.round(69 + 12 * Math.log2(f / 440));
    const isOctave = (midi - s.root) % 12 === 0;
    return { y: freqToFraction(f, s), label: isOctave ? noteName(f) : null };
  });
}

/** "m:ss.t" style elapsed time, e.g. 65.4 -> "1:05.4". */
export function formatElapsed(seconds: number): string {
  const t = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const tenths = Math.floor(t * 10);
  const m = Math.floor(tenths / 600);
  const s = Math.floor((tenths % 600) / 10);
  return `${m}:${String(s).padStart(2, "0")}.${tenths % 10}`;
}

export type BadgeView = { visible: boolean; text: string; recording: boolean };

/** What the recording badge shows for a snapshot. `elapsed` is seconds since the take began. */
export function badgeView(snap: ThereminSnapshot, elapsed: number): BadgeView {
  if (snap.phase === "recording") return { visible: true, recording: true, text: `● REC ${formatElapsed(elapsed)}` };
  if (snap.phase === "countdown") return { visible: true, recording: false, text: `Get ready… ${snap.countdown ?? ""}` };
  return { visible: false, recording: false, text: "" };
}

// ---- DOM wiring ----

const GUIDE_BG = "#14161a";
const LINE_COLOR = "rgba(255,255,255,.25)";
const DOT_COLOR = "#ff6ad5";
const SCOPE_COLOR = "#7be0a4";

function sizeCanvas(c: HTMLCanvasElement): { w: number; h: number } {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(c.clientWidth * dpr));
  const h = Math.max(1, Math.round(c.clientHeight * dpr));
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
  return { w, h };
}

export function drawPitchGuide(
  canvas: HTMLCanvasElement,
  s: ThereminSettings,
  freq: number | null,
  active: boolean,
): void {
  const g = canvas.getContext("2d");
  if (!g) return;
  const { w, h } = sizeCanvas(canvas);
  g.fillStyle = GUIDE_BG;
  g.fillRect(0, 0, w, h);
  const pad = 10;
  const yOf = (f: number) => pad + f * (h - 2 * pad);
  g.font = `${Math.round(h / 40 + 6)}px system-ui, sans-serif`;
  g.textBaseline = "middle";
  for (const line of guideLines(s)) {
    const y = yOf(line.y);
    g.strokeStyle = line.label ? "rgba(255,255,255,.5)" : LINE_COLOR;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(w, y);
    g.stroke();
    if (line.label) {
      g.fillStyle = "rgba(255,255,255,.7)";
      g.fillText(line.label, 3, y - 7);
    }
  }
  if (freq !== null && active) {
    g.fillStyle = DOT_COLOR;
    g.beginPath();
    g.arc(w / 2, yOf(freqToFraction(freq, s)), Math.max(5, w / 10), 0, Math.PI * 2);
    g.fill();
  }
}

function drawScope(canvas: HTMLCanvasElement, analyser: AnalyserNode | null, buf: Float32Array<ArrayBuffer>): void {
  const g = canvas.getContext("2d");
  if (!g) return;
  const { w, h } = sizeCanvas(canvas);
  g.fillStyle = GUIDE_BG;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = SCOPE_COLOR;
  g.lineWidth = 1.5;
  g.beginPath();
  if (!analyser) {
    g.moveTo(0, h / 2);
    g.lineTo(w, h / 2);
  } else {
    analyser.getFloatTimeDomainData(buf);
    // Draw a window long enough to show a few cycles at low pitch.
    const n = Math.min(buf.length, 1024);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * w;
      const y = h / 2 - buf[i] * (h / 2) * 0.9;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
  }
  g.stroke();
}

export type ThereminUi = { dispose(): void };

export type ThereminUiDeps = {
  controller: ThereminController;
  store: Store;
  settings: SettingsHolder;
};

function ensure<K extends keyof HTMLElementTagNameMap>(id: string, tag: K, parent: HTMLElement): HTMLElementTagNameMap[K] {
  const found = document.getElementById(id);
  if (found) return found as HTMLElementTagNameMap[K];
  const e = document.createElement(tag);
  e.id = id;
  parent.append(e);
  return e;
}

/**
 * Mount the theremin UI. Expects `#theremin-panel` (guide, volume, scope), `#rec-badge`,
 * `#theremin-settings-btn` and `#theremin-settings` in index.html; missing elements are skipped.
 */
export function initThereminUi(deps: ThereminUiDeps): ThereminUi {
  const { controller, store, settings } = deps;
  const panel = document.getElementById("theremin-panel");
  const badge = document.getElementById("rec-badge");
  const popover = document.getElementById("theremin-settings");
  const btn = document.getElementById("theremin-settings-btn");

  let guide: HTMLCanvasElement | null = null;
  let scope: HTMLCanvasElement | null = null;
  let volFill: HTMLElement | null = null;
  let noteEl: HTMLElement | null = null;
  if (panel) {
    panel.textContent = "";
    noteEl = ensure("theremin-note", "div", panel);
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:6px;flex:1;min-height:0;";
    guide = document.createElement("canvas");
    guide.id = "theremin-guide";
    guide.style.cssText = "flex:1;min-width:0;height:100%;border-radius:4px;";
    const vol = document.createElement("div");
    vol.id = "theremin-volume";
    vol.title = "Volume";
    vol.style.cssText = "width:12px;background:#2a2e36;border-radius:4px;position:relative;overflow:hidden;";
    volFill = document.createElement("div");
    volFill.style.cssText = "position:absolute;left:0;right:0;bottom:0;height:0;background:#4cc2ff;";
    vol.append(volFill);
    row.append(guide, vol);
    scope = document.createElement("canvas");
    scope.id = "theremin-scope";
    scope.style.cssText = "width:100%;height:60px;border-radius:4px;flex:none;";
    panel.append(row, scope);
  }

  let snap = controller.getSnapshot();
  let takeStartPlayhead = 0;
  let raf = 0;
  const scopeBuf = new Float32Array(new ArrayBuffer(2048 * 4));

  function renderStatic(): void {
    if (panel) panel.style.display = snap.phase === "idle" ? "none" : "flex";
    const elapsed = store.getState().playhead - takeStartPlayhead;
    const b = badgeView(snap, elapsed);
    if (badge) {
      badge.style.display = b.visible ? "" : "none";
      badge.textContent = b.text;
      badge.style.background = b.recording ? "#d32f2f" : "#555b66";
    }
    if (noteEl) noteEl.textContent = snap.point && snap.point.vol > 0 ? noteName(snap.point.freq) : "–";
    if (volFill) volFill.style.height = `${Math.round((snap.point?.vol ?? 0) * 100)}%`;
    // Settings are fixed during a take (Req 3.5: set before a take).
    if (btn) (btn as HTMLButtonElement).disabled = snap.phase !== "idle";
    if (snap.phase !== "idle" && popover) popover.hidden = true;
  }

  function frame(): void {
    raf = 0;
    if (snap.phase === "idle") return;
    if (guide) drawPitchGuide(guide, settings.get(), snap.point?.freq ?? null, (snap.point?.vol ?? 0) > 0);
    if (scope) drawScope(scope, controller.getAnalyser(), scopeBuf);
    renderStatic(); // refreshes elapsed time as the playhead moves
    raf = requestAnimationFrame(frame);
  }

  const unsubscribe = controller.subscribe((s) => {
    const was = snap.phase;
    snap = s;
    if (s.phase === "recording" && was !== "recording") takeStartPlayhead = store.getState().playhead;
    renderStatic();
    if (s.phase !== "idle" && raf === 0) raf = requestAnimationFrame(frame);
  });

  // ---- Settings popover ----
  const cleanups: (() => void)[] = [];
  if (popover && btn) {
    buildPopover(popover, settings);
    const toggle = () => {
      if (snap.phase === "idle") popover.hidden = !popover.hidden;
    };
    btn.addEventListener("click", toggle);
    const onDocClick = (e: MouseEvent) => {
      const t = e.target as Node | null;
      if (!popover.hidden && t && !popover.contains(t) && !btn.contains(t)) popover.hidden = true;
    };
    document.addEventListener("click", onDocClick);
    cleanups.push(() => {
      btn.removeEventListener("click", toggle);
      document.removeEventListener("click", onDocClick);
    });
  }

  renderStatic();

  return {
    dispose() {
      unsubscribe();
      if (raf) cancelAnimationFrame(raf);
      for (const c of cleanups) c();
    },
  };
}

function buildPopover(popover: HTMLElement, settings: SettingsHolder): void {
  popover.textContent = "";
  const s = settings.get();

  const field = (label: string, control: HTMLElement): HTMLLabelElement => {
    const l = document.createElement("label");
    l.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:12px;margin:6px 0;";
    const span = document.createElement("span");
    span.textContent = label;
    l.append(span, control);
    return l;
  };
  const select = <T extends string>(
    options: readonly T[],
    labels: Record<T, string>,
    value: T,
    onChange: (v: T) => void,
  ) => {
    const sel = document.createElement("select");
    for (const o of options) {
      const opt = document.createElement("option");
      opt.value = o;
      opt.textContent = labels[o];
      sel.append(opt);
    }
    sel.value = value;
    sel.addEventListener("change", () => onChange(sel.value as T));
    return sel;
  };
  const checkbox = (value: boolean, onChange: (v: boolean) => void) => {
    const c = document.createElement("input");
    c.type = "checkbox";
    c.checked = value;
    c.addEventListener("change", () => onChange(c.checked));
    return c;
  };

  const duck = document.createElement("input");
  duck.type = "range";
  duck.min = "0";
  duck.max = "100";
  duck.value = String(Math.round(s.videoDuck * 100));
  const duckVal = document.createElement("span");
  duckVal.textContent = `${duck.value}%`;
  duck.addEventListener("input", () => {
    duckVal.textContent = `${duck.value}%`;
    settings.set({ videoDuck: Number(duck.value) / 100 });
  });
  const duckBox = document.createElement("span");
  duckBox.style.cssText = "display:flex;gap:6px;align-items:center;";
  duckBox.append(duck, duckVal);

  const title = document.createElement("strong");
  title.textContent = "Theremin settings";
  popover.append(
    title,
    field("Scale", select(SCALES, SCALE_LABELS, s.scale, (v) => settings.set({ scale: v }))),
    field("Tone", select(TONES, TONE_LABELS, s.tone, (v) => settings.set({ tone: v }))),
    field("Echo", checkbox(s.echo, (v) => settings.set({ echo: v }))),
    field("Reverb", checkbox(s.reverb, (v) => settings.set({ reverb: v }))),
    field("Video volume during takes", duckBox),
  );
}
