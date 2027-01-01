/**
 * Works out whether a video already has the shape the user asked for.
 *
 * Two cases used to come out wrong or wasteful when 9:16 was picked for a video that was
 * 9:16 already:
 *  - the file is 9:16: it needs no background, only a resize (or no work at all);
 *  - a 9:16 picture was saved inside a wider frame with black bars: fitting that frame
 *    into 9:16 shrank the picture a second time, bars inside bars.
 *
 * Shared by the Android and desktop apps. No dependencies; types in `framing.d.ts`.
 */
'use strict';

/** Shape difference nobody can see once stretched: 478x850 and 464x832 count as 9:16. */
const SHAPE_TOLERANCE = 0.02;
/** Bars thinner than this are not worth acting on. */
const MIN_BAR = 0.04;
/** Where to look, as fractions of the duration. Several, so one dark scene can't mislead. */
const SAMPLE_POINTS = [0.1, 0.3, 0.5, 0.7, 0.9];
const MIN_SAMPLES = 3;

function matchesShape(width, height, target, tolerance = SHAPE_TOLERANCE) {
  if (!(width > 0) || !(height > 0)) return false;
  return Math.abs((width / height) / (target.width / target.height) - 1) <= tolerance;
}

/** ffmpeg arguments that look for black bars at one moment. Results arrive in its log. */
function barDetectArgs(inputPath, atSec) {
  return [
    '-hide_banner', '-nostats', '-nostdin', '-ss', atSec.toFixed(2), '-i', inputPath,
    '-map', '0:v:0', '-frames:v', '10', '-vf', 'cropdetect=limit=24:round=2:reset=0',
    '-f', 'null', '-',
  ];
}

/** The last picture area cropdetect reported, or null (an all-black moment has none). */
function parseBarLog(log) {
  const found = String(log || '').match(/crop=-?\d+:-?\d+:-?\d+:-?\d+/g);
  if (!found) return null;
  const [width, height, x, y] = found[found.length - 1].slice(5).split(':').map(Number);
  return width > 0 && height > 0 && x >= 0 && y >= 0 ? { width, height, x, y } : null;
}

/**
 * The crop that removes black bars, or null. Only returned when what is left has the
 * target's shape, so a dark or letterboxed video of any other shape is never touched.
 */
function barCrop(frame, boxes, target) {
  const seen = boxes.filter(Boolean);
  if (seen.length < MIN_SAMPLES) return null;
  const x = Math.min(...seen.map((b) => b.x));
  const y = Math.min(...seen.map((b) => b.y));
  const width = Math.max(...seen.map((b) => b.x + b.width)) - x;
  const height = Math.max(...seen.map((b) => b.y + b.height)) - y;
  if (x + width > frame.width || y + height > frame.height) return null;

  const removed = Math.max(1 - width / frame.width, 1 - height / frame.height);
  if (removed < MIN_BAR || !matchesShape(width, height, target, SHAPE_TOLERANCE * 1.5)) return null;
  return `crop=${width}:${height}:${x}:${y}`;
}

/**
 * `fills`: the picture has the target's shape, so no background is needed.
 * `crop`: filter that removes baked-in black bars first, or ''.
 * `runLog` runs ffmpeg with the given arguments and resolves to its log.
 */
async function detectFraming({ frame, target, durationSec, inputPath, runLog }) {
  const none = { fills: false, crop: '' };
  if (!target || !frame || !(frame.width > 0) || !(frame.height > 0)) return none;
  if (matchesShape(frame.width, frame.height, target)) return { fills: true, crop: '' };
  if (!(durationSec > 0)) return none;

  const boxes = [];
  for (const point of SAMPLE_POINTS) {
    try {
      boxes.push(parseBarLog(await runLog(barDetectArgs(inputPath, durationSec * point))));
    } catch {
      boxes.push(null);
    }
    // A full-frame picture settles it: there are no bars to remove.
    const last = boxes[boxes.length - 1];
    if (last && last.width >= frame.width * (1 - MIN_BAR) && last.height >= frame.height * (1 - MIN_BAR)) return none;
  }
  const crop = barCrop(frame, boxes, target);
  return crop ? { fills: true, crop } : none;
}

/** Filter for a picture that fills the frame: no background, no second copy. */
function fillFilter(framing, target) {
  return `${framing.crop ? `${framing.crop},` : ''}scale=${target.width}:${target.height},setsar=1`;
}

module.exports = { matchesShape, parseBarLog, barCrop, detectFraming, fillFilter };
