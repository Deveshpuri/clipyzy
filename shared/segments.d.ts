export type Segment = {
  /** 0-based position in the clip list. */
  index: number;
  startSec: number;
  endSec: number;
};

export function computeFixedSegments(durationSec: number, segmentSec: number): Segment[];

export function computeRandomSegments(
  durationSec: number,
  minSec: number,
  maxSec: number,
  rng?: () => number
): Segment[];

export function totalSegmentsDuration(segments: Segment[]): number;

export function sanitizeTitle(title: string): string;

/** Uniform clip length when all but the last segment match, else `null`. */
export function uniformClipLength(segments: Segment[]): number | null;

/** Characters a `-segment_times` list would occupy. */
export function boundaryCharCount(segments: Segment[]): number;

export const MAX_BOUNDARY_CHARS: number;
