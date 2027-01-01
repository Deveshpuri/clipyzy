type Size = { width: number; height: number };
export function laneBytes(source: Size | null, output: Size | null): number;
export type LaneTuner = {
  readonly lanes: number;
  update(doneSec: number, active: number, now: number): number;
  refuse(): void;
};
export function createLaneTuner(options: {
  start: number;
  max: number;
  windowMs?: number;
  retryMs?: number;
  freeBytes?: () => number | null;
  clipBytes?: number;
  reserveBytes?: number;
}): LaneTuner;
