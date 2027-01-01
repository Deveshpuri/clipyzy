/**
 * Output size of reformatted clips, shared by the Android and desktop apps.
 *
 * 'small' exists for long videos: half the width and height at a bitrate that keeps a
 * 2 h 42 min video around 630 MB, where full size needs several gigabytes.
 * 'original' has no target size (null), so the choice does not apply to it.
 */
'use strict';

const TARGET_DIMS = {
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
  original: null,
};

const SMALL_SCALE = 0.5;
const SMALL_VIDEO_BITRATE = 450_000;
const SMALL_AUDIO_BITRATE = 64_000;

/** Output dimensions, or null when the source size is kept. */
function targetDims(aspect, size) {
  const full = TARGET_DIMS[aspect] || null;
  if (!full || size !== 'small') return full;
  return { width: full.width * SMALL_SCALE, height: full.height * SMALL_SCALE };
}

/** True when copying the source untouched would defeat the point of asking for small clips. */
function tooBigToCopy(source, dims, size) {
  return size === 'small' && Boolean(dims) && source.width > dims.width * 1.1;
}

module.exports = { SMALL_SCALE, SMALL_VIDEO_BITRATE, SMALL_AUDIO_BITRATE, targetDims, tooBigToCopy };
