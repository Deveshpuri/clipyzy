/**
 * Finds how many clips to encode at once on the device it is running on.
 *
 * The best number depends on the processor, the encoder, the video and whatever else is
 * running, so it is measured instead of looked up: one more clip at a time is tried, and
 * kept only when the whole split really gets faster. Tried again now and then, because a
 * busy computer may be idle ten minutes later.
 *
 * Memory comes first. Another clip is only tried while the device keeps `reserveBytes`
 * free, and one is given up when other programs eat into that.
 */
'use strict';

/** Smaller gains than this are noise, and not worth the extra heat. */
const WORTHWHILE = 1.06;
/** A clip that just started is still opening files; it is not measured yet. */
const WARM_UP_MS = 2000;
const MEMORY_CHECK_MS = 2000;
/** Below this share of the reserve, a clip is given up. Lower than the limit for adding one, so it doesn't flip back and forth. */
const LOW_MEMORY = 0.7;

/** Rough memory one clip needs, measured with ffmpeg: a fixed part plus frames in and out. */
function laneBytes(source, output) {
  const pixels = (size) => (size ? size.width * size.height : 1920 * 1080);
  return 120e6 + 45 * pixels(source) + 30 * pixels(output || source);
}

/** `freeBytes` returns the memory available now, or null when the device can't say. */
function createLaneTuner({
  start, max, windowMs = 10_000, retryMs = 90_000, freeBytes = () => null, clipBytes = 0, reserveBytes = 0,
}) {
  const hasRoomFor = (count) => {
    const free = freeBytes();
    return free === null || free - count * clipBytes >= reserveBytes;
  };
  let lanes = Math.max(1, Math.min(start, max));
  while (lanes > 1 && !hasRoomFor(lanes)) lanes -= 1;
  let memoryCheckedAt = 0;
  let limit = Math.max(1, max);
  let best = null;
  let settledAt = null;
  let from = null;

  const restart = (now) => { from = { at: now + WARM_UP_MS, done: null }; };

  return {
    get lanes() { return lanes; },

    /** Reports progress. `doneSec`: seconds of video finished so far, partial clips included. */
    update(doneSec, active, now) {
      if (now - memoryCheckedAt >= MEMORY_CHECK_MS) {
        memoryCheckedAt = now;
        const free = freeBytes();
        // Only once the last reduction has taken effect, or one dip would drop every lane.
        if (free !== null && free < reserveBytes * LOW_MEMORY && lanes > 1 && active <= lanes) {
          lanes -= 1;
          settledAt = now;
          return lanes;
        }
      }
      if (settledAt !== null) {
        if (now - settledAt < retryMs || lanes >= limit) return lanes;
        settledAt = null;
        best = null;
        from = null;
      }
      // With a lane standing empty, the speed says nothing about this many lanes.
      if (from === null || active < lanes) {
        restart(now);
        return lanes;
      }
      if (now < from.at) return lanes;
      if (from.done === null) {
        from = { at: now, done: doneSec };
        return lanes;
      }
      if (now - from.at < windowMs) return lanes;

      const rate = (doneSec - from.done) / (now - from.at);
      if (best === null || rate > best.rate * WORTHWHILE) {
        best = { lanes, rate };
        if (lanes < limit && hasRoomFor(1)) lanes += 1;
        else settledAt = now;
      } else {
        lanes = best.lanes;
        settledAt = now;
      }
      restart(now);
      return lanes;
    },

    /** An encoder refused to run beside the others: never go back to this many. */
    refuse() {
      limit = Math.max(1, lanes - 1);
      lanes = limit;
      best = null;
      from = null;
    },
  };
}

module.exports = { createLaneTuner, laneBytes };
