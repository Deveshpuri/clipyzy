/**
 * Split maths for the Android app.
 *
 * The algorithm itself lives in `shared/segments.js`, which the desktop app also uses. This file
 * stays as the app's import path (`@/utils/segments`) so nothing else had to change, and
 * it keeps the development-time sanity checks, which are React Native specific.
 */
import {
  computeFixedSegments,
  computeRandomSegments,
  sanitizeTitle,
  totalSegmentsDuration,
  uniformClipLength,
  boundaryCharCount,
  MAX_BOUNDARY_CHARS,
  type Segment,
} from '../../shared/segments';

export type { Segment };
export {
  computeFixedSegments,
  computeRandomSegments,
  sanitizeTitle,
  totalSegmentsDuration,
  uniformClipLength,
  boundaryCharCount,
  MAX_BOUNDARY_CHARS,
};

if (__DEV__) {
  // Lightweight runtime sanity checks; there is no test runner in the app bundle, so
  // these run once in development and report via console.assert.
  const fixed = computeFixedSegments(95, 30);
  console.assert(fixed.length === 4, '[segments] fixed: expected 4 segments for 95s @ 30s');
  console.assert(
    fixed[3].startSec === 90 && fixed[3].endSec === 95,
    '[segments] fixed: last segment should cover the remainder'
  );
  console.assert(computeFixedSegments(0, 30).length === 0, '[segments] fixed: zero duration yields no segments');

  const evenSplit = computeRandomSegments(100, 25, 45, () => 0);
  console.assert(
    evenSplit.length > 0 && evenSplit[evenSplit.length - 1].endSec === 100,
    '[segments] random: segments should cover the full duration'
  );
  console.assert(
    evenSplit.every((s) => s.endSec - s.startSec >= 25 - 0.01),
    '[segments] random: every segment should be at least minSec after merging'
  );

  const mergeCase = computeRandomSegments(52, 25, 45, () => 0);
  console.assert(mergeCase.length === 2, '[segments] random: short remainder should merge into the previous clip');
  console.assert(mergeCase[1]?.endSec === 52, '[segments] random: merged clip should extend to the full duration');
}
