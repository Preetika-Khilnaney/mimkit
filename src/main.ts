import { dispatch, installKeyboard } from "./app/commands";
import { store } from "./app/store";
import { createGestureMachine, type GestureOutput } from "./vision/gestureMachine";
import { initCameraPreview } from "./ui/cameraPreview";
import { initMediaBin } from "./ui/mediaBin";
import { initPlayback } from "./playback/engine";
import { initTimeline } from "./timeline/view";
import { initStartFlow } from "./vision/handTracker";

// Entry point: wires the Start button and (in later tasks) the rest of the app.
const startBtn = document.getElementById("start-btn") as HTMLButtonElement | null;

/** Latest gesture-machine output; the HUD (task 9.3) reads this for the ring and gesture name. */
export let latestGesture: GestureOutput | null = null;
installKeyboard();
initMediaBin();
initPlayback();
initTimeline();

const cameraVideo = document.getElementById("camera-video") as HTMLVideoElement | null;

if (startBtn && cameraVideo) {
  // Start click is the user gesture that unlocks camera and audio.
  const overlay = document.getElementById("camera-overlay") as HTMLCanvasElement | null;
  const drawHands = overlay ? initCameraPreview(cameraVideo, overlay) : null;
  initStartFlow(startBtn, cameraVideo, (tracker) => {
    if (drawHands) tracker.onFrame(drawHands);
    const machine = createGestureMachine();
    machine.setMode(store.getState().mode);
    store.subscribe((s) => machine.setMode(s.mode));
    tracker.onFrame((frame) => {
      latestGesture = machine.update(frame);
      for (const cmd of latestGesture.commands) {
        if (cmd === "enterScrub") store.set({ mode: "scrub" });
        else dispatch(cmd);
      }
    });
  });
} else {
  startBtn?.addEventListener("click", () => {
    document.getElementById("start-overlay")?.setAttribute("hidden", "");
  });
}
