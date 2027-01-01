/**
 * Pure, deterministic maths for turning a video duration into a list of clip segments.
 *
 * The single source of truth for both the Android app and the desktop app, so they can't
 * disagree about where clips begin.
 *
 * Plain CommonJS with no dependencies so Metro, Node and `pkg` can all consume it
 * unchanged. Types live in `segments.d.ts`.
 */
'use strict';

/** Rounds to hundredths of a second to avoid drift when chaining additions. */
function round2(value) {
  return Math.round(value * 100) / 100;
}

/**
 * Splits `durationSec` into consecutive fixed-length segments of `segmentSec`.
 * The final segment covers whatever remains and may be shorter.
 */
function computeFixedSegments(durationSec, segmentSec) {
  if (!(durationSec > 0) || !(segmentSec > 0)) return [];

  const total = round2(durationSec);
  const segments = [];
  let start = 0;
  let index = 0;

  while (start < total - 0.001) {
    const end = Math.min(round2(start + segmentSec), total);
    segments.push({ index, startSec: round2(start), endSec: end });
    start = end;
    index += 1;
  }

  return segments;
}

/** Most clips of at least `minSec` that fit in `sec`. The slack absorbs rounding. */
function clipsThatFit(sec, minSec) {
  return Math.floor((sec + 0.005) / minSec);
}

/** Whether `sec` can be cut into clips that all stay within [minSec, maxSec]. */
function dividesInRange(sec, minSec, maxSec) {
  return sec <= clipsThatFit(sec, minSec) * maxSec + 0.005;
}

/**
 * Splits `durationSec` into consecutive segments of random length in [minSec, maxSec].
 * A length that would strand a remainder outside the range is drawn again from those that
 * don't, so the last clip stays in range too.
 *
 * Some videos can't be cut that way at all (50s into 30-40s clips). Only then is a short
 * remainder merged into the previous clip rather than left as a stub.
 *
 * `rng` is injectable so the algorithm stays testable and deterministic.
 */
function computeRandomSegments(durationSec, minSec, maxSec, rng) {
  const random = rng || Math.random;
  if (!(durationSec > 0) || !(minSec > 0) || !(maxSec >= minSec)) return [];

  const total = round2(durationSec);
  const segments = [];
  let start = 0;
  let index = 0;

  while (start < total - 0.001) {
    const remaining = round2(total - start);
    let length = round2(minSec + random() * (maxSec - minSec));
    if (dividesInRange(remaining, minSec, maxSec) && !dividesInRange(Math.max(0, round2(remaining - length)), minSec, maxSec)) {
      const after = clipsThatFit(remaining, minSec) - 1;
      const shortest = Math.max(minSec, remaining - after * maxSec);
      const longest = Math.min(maxSec, remaining - after * minSec);
      length = round2(shortest + random() * (longest - shortest));
    }
    const end = Math.min(round2(start + length), total);
    segments.push({ index, startSec: round2(start), endSec: end });
    start = end;
    index += 1;
  }

  if (segments.length > 1) {
    const last = segments[segments.length - 1];
    if (round2(last.endSec - last.startSec) < minSec) {
      segments.pop();
      segments[segments.length - 1].endSec = last.endSec;
    }
  }

  return segments;
}

/** Total covered duration, used for sanity checks. */
function totalSegmentsDuration(segments) {
  return round2(segments.reduce((sum, s) => sum + (s.endSec - s.startSec), 0));
}

/**
 * Makes a user-supplied title safe as a filename: keeps letters, digits, dash and
 * underscore, collapses everything else to `_`.
 */
function sanitizeTitle(title) {
  const cleaned = String(title || '')
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'clip';
}

/**
 * The uniform clip length when every segment but the last shares one duration, else
 * `null`.
 *
 * Callers use this to emit ffmpeg's constant `-segment_time` instead of listing every
 * boundary. It matters at length: a 10-hour source at 5s clips yields a
 * `-segment_times` string of ~70,000 characters, past the 32,767-character Windows
 * command-line limit. `-segment_time` is a fixed cost at any duration.
 */
function uniformClipLength(segments) {
  if (segments.length < 2) return null;
  const first = Number((segments[0].endSec - segments[0].startSec).toFixed(2));
  for (let i = 1; i < segments.length - 1; i++) {
    if (Number((segments[i].endSec - segments[i].startSec).toFixed(2)) !== first) return null;
  }
  return first;
}

/** Above this, the boundary list risks the OS command-line limit. */
const MAX_BOUNDARY_CHARS = 20000;

/** Characters a `-segment_times` list would occupy for these segments. */
function boundaryCharCount(segments) {
  if (segments.length < 2) return 0;
  return segments.slice(1).map((s) => s.startSec.toFixed(3)).join(',').length;
}

module.exports = {
  computeFixedSegments,
  computeRandomSegments,
  totalSegmentsDuration,
  sanitizeTitle,
  uniformClipLength,
  boundaryCharCount,
  MAX_BOUNDARY_CHARS,
};
