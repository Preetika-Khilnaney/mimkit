import { DrawingUtils, GestureRecognizer } from "@mediapipe/tasks-vision";
import type { HandFrame } from "../vision/types";

const COLORS = { left: "#4cc2ff", right: "#ffb74d" } as const;

/**
 * Draws the hand skeleton over the (CSS-mirrored) camera video.
 * HandFrame landmarks are already mirrored, so they are drawn as-is.
 * Returns a function to feed frames to.
 */
export function initCameraPreview(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
): (frame: HandFrame) => void {
  const ctx = canvas.getContext("2d");
  const utils = ctx ? new DrawingUtils(ctx) : null;

  return (frame) => {
    if (!ctx || !utils) return;
    const w = video.videoWidth || canvas.clientWidth;
    const h = video.videoHeight || canvas.clientHeight;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const hand of frame.hands) {
      const color = COLORS[hand.side];
      const lms = hand.landmarks.map((l) => ({ ...l, visibility: 1 }));
      utils.drawConnectors(lms, GestureRecognizer.HAND_CONNECTIONS, {
        color,
        lineWidth: 3,
      });
      utils.drawLandmarks(lms, { color: "#ffffff", fillColor: color, lineWidth: 1, radius: 3 });
    }
  };
}
