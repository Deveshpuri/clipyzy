export type Size = { width: number; height: number };
export type Framing = {
  /** The picture already has the target's shape, so no background is needed. */
  fills: boolean;
  /** Filter that removes baked-in black bars, or ''. */
  crop: string;
};
export type PictureArea = Size & { x: number; y: number };

export function matchesShape(width: number, height: number, target: Size, tolerance?: number): boolean;
export function parseBarLog(log: string): PictureArea | null;
export function barCrop(frame: Size, boxes: (PictureArea | null)[], target: Size): string | null;
export function detectFraming(params: {
  frame: Size | null;
  target: Size | null;
  durationSec: number;
  inputPath: string;
  runLog: (args: string[]) => Promise<string>;
}): Promise<Framing>;
export function fillFilter(framing: Framing, target: Size): string;
