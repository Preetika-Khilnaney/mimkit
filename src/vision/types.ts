export type Landmark = { x: number; y: number; z: number };

export type HandFrame = {
  t: number; // ms
  hands: { side: "left" | "right"; gesture: string; score: number; landmarks: Landmark[] }[];
};
