import { FilesetResolver, GestureRecognizer } from "@mediapipe/tasks-vision";
import type { HandFrame } from "./types";
import { correctHandedness, mirrorLandmarks } from "./handGeometry";

export type { HandFrame } from "./types";

const WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task";

export type HandTracker = {
  /** Subscribe to frames. Returns an unsubscribe function. */
  onFrame(cb: (f: HandFrame) => void): () => void;
  stop(): void;
};

export type StartResult =
  | { ok: true; tracker: HandTracker; audioContext: AudioContext }
  | { ok: false; reason: "camera-denied" | "model-failed"; message: string };

let sharedAudioCtx: AudioContext | null = null;

/** Shared AudioContext; created/resumed from the Start click (user gesture). */
export function getAudioContext(): AudioContext {
  sharedAudioCtx ??= new AudioContext();
  return sharedAudioCtx;
}

function setBanner(text: string): void {
  const el = document.getElementById("banner");
  if (el) el.textContent = text;
}

async function openCamera(video: HTMLVideoElement): Promise<void> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: 640, height: 480, facingMode: "user" },
    audio: false,
  });
  video.srcObject = stream;
  await video.play();
}

async function loadRecognizer(): Promise<GestureRecognizer> {
  const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
  const make = (delegate: "GPU" | "CPU") =>
    GestureRecognizer.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: "VIDEO",
      numHands: 2,
    });
  try {
    return await make("GPU");
  } catch {
    return await make("CPU");
  }
}

/**
 * Camera permission, AudioContext resume, and model load. Does not touch the
 * overlay; the caller decides what to do with the result.
 */
export async function startHandTracking(video: HTMLVideoElement): Promise<StartResult> {
  const audioContext = getAudioContext();
  await audioContext.resume().catch(() => undefined);

  try {
    await openCamera(video);
  } catch (e) {
    const name = (e as DOMException)?.name;
    const message =
      name === "NotAllowedError" || name === "SecurityError"
        ? "Camera access was denied. Gestures are disabled; use the keyboard instead."
        : "No usable camera was found. Gestures are disabled; use the keyboard instead.";
    return { ok: false, reason: "camera-denied", message };
  }

  let recognizer: GestureRecognizer;
  try {
    recognizer = await loadRecognizer();
  } catch {
    stopStream(video);
    return {
      ok: false,
      reason: "model-failed",
      message: "Failed to load the hand-tracking model. Check your connection and retry.",
    };
  }

  const listeners = new Set<(f: HandFrame) => void>();
  let running = true;
  let lastVideoTime = -1;
  let handle = 0;

  const process = (now: number) => {
    if (!running) return;
    if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
      lastVideoTime = video.currentTime;
      try {
        const res = recognizer.recognizeForVideo(video, now);
        const frame: HandFrame = { t: now, hands: [] };
        res.landmarks.forEach((lm, i) => {
          const cat = res.gestures[i]?.[0];
          const side = correctHandedness(res.handedness[i]?.[0]?.categoryName ?? "");
          frame.hands.push({
            side,
            gesture: cat?.categoryName ?? "None",
            score: cat?.score ?? 0,
            landmarks: mirrorLandmarks(lm),
          });
        });
        listeners.forEach((cb) => cb(frame));
      } catch (err) {
        console.error("recognizeForVideo failed", err);
      }
    }
    schedule();
  };

  const schedule = () => {
    if (!running) return;
    if ("requestVideoFrameCallback" in video) {
      handle = video.requestVideoFrameCallback((now) => process(now));
    } else {
      handle = requestAnimationFrame((now) => process(now));
    }
  };
  schedule();

  const tracker: HandTracker = {
    onFrame(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    stop() {
      running = false;
      if ("cancelVideoFrameCallback" in video) video.cancelVideoFrameCallback(handle);
      else cancelAnimationFrame(handle);
      recognizer.close();
      stopStream(video);
      listeners.clear();
    },
  };
  return { ok: true, tracker, audioContext };
}

function stopStream(video: HTMLVideoElement): void {
  const s = video.srcObject as MediaStream | null;
  s?.getTracks().forEach((t) => t.stop());
  video.srcObject = null;
}

/**
 * Wires the Start button: shows a loading indicator, runs startup, shows a
 * retry banner on model failure, and dismisses the overlay on success or
 * camera denial (keyboard fallback stays usable).
 */
export function initStartFlow(
  startBtn: HTMLButtonElement,
  video: HTMLVideoElement,
  onTracker: (t: HandTracker) => void,
): void {
  const overlay = document.getElementById("start-overlay");
  const idleLabel = startBtn.textContent || "Start";
  let busy = false;

  startBtn.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    startBtn.disabled = true;
    startBtn.textContent = "Loading…";
    setBanner("");

    const result = await startHandTracking(video);
    busy = false;
    startBtn.disabled = false;

    if (result.ok) {
      onTracker(result.tracker);
      overlay?.setAttribute("hidden", "");
    } else if (result.reason === "model-failed") {
      startBtn.textContent = "Retry";
      setBanner(result.message);
    } else {
      startBtn.textContent = idleLabel;
      setBanner(result.message);
      overlay?.setAttribute("hidden", "");
      showPersistentNotice(result.message);
    }
  });
}

function showPersistentNotice(message: string): void {
  const hint = document.getElementById("hud-hint");
  if (hint) hint.textContent = message;
}
