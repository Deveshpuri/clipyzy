/**
 * The text blocks burned into each clip.
 *
 * One job carries a list of them. Each block is independent — its own words, font,
 * size, colour, placement and timing — because a hook at the top and a "Part 12" at
 * the bottom are two different things that happened to be crammed into one line before.
 *
 * Shared by the server and the app so a job renders identically wherever it runs. The
 * app posts what it previewed; if the two disagreed about defaults, the clip that came
 * back would not be the clip that was designed.
 *
 * Everything here is sanitising, not merely validating: values reach an ffmpeg
 * filtergraph, where an unchecked string is not a bad value but a different command.
 * Nothing is passed through — a colour is rebuilt from a matched pattern, a number is
 * clamped into range, an enum falls back to a known member.
 */
'use strict';

const { ADVANCE_RATIO, FONT_ORDER } = require('./fonts');
const { lineWidthEm } = require('./fontMetrics');

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/** More than this on one clip is a collage, not a caption — and each costs a filter pass. */
const MAX_BLOCKS = 5;

/** An hour is longer than any clip anyone splits to; past that it is a typo. */
const MAX_SECONDS = 3600;

/** Longer than this is not a title card, and the filtergraph has to stay a sane size. */
const MAX_TEXT_CHARS = 500;
const MAX_LINES = 8;

const FONTS = FONT_ORDER;

const DEFAULTS = {
  font: 'bebas',
  color: '#ffffff',
  strokeColor: '#000000',
  strokeWidth: 3,
  boxColor: '#000000',
  boxOpacity: 0.45,
  align: 'center',
  opacity: 1,
  startSec: 0,
  seconds: 3,
  everyPart: true,
  showPart: false,
  autoFit: true,
};

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/**
 * A block's on-screen duration. 0 is meaningful — "until the clip ends" — so it has to
 * be told apart from a value that is simply wrong.
 */
function duration(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return DEFAULTS.seconds;
  return Math.min(MAX_SECONDS, n);
}

function sanitizeColor(value, fallback) {
  return typeof value === 'string' && HEX_COLOR_RE.test(value) ? value : fallback;
}

/**
 * Keeps the shape of what was typed — line breaks and blank lines included — while
 * removing what a terminal, a file path or a filtergraph would choke on.
 *
 * Blank lines are deliberately preserved: a gap between a title and a call to action is
 * a design decision, and collapsing it silently rewrites what someone wrote. Carriage
 * returns go because the text is written to a file ffmpeg reads literally, and a stray
 * \r renders as a box glyph in some fonts.
 */
function sanitizeText(raw) {
  const text = String(raw ?? '')
    .replace(/\r\n?/g, '\n')
    // Control characters other than newline have no visual meaning here and several
    // are actively hostile in a file ffmpeg reads back.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .slice(0, MAX_TEXT_CHARS);

  const lines = text.split('\n').slice(0, MAX_LINES);
  // Trailing blank lines shift the whole block upward for no visible reason; leading
  // and interior ones are kept, since those are the ones people put there on purpose.
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
  return lines.join('\n');
}

/**
 * Text without what the clips can't show: emojis, which the fonts have no shape for, and
 * scripts such as Hindi, whose letters join and which drawtext breaks apart. Plain code
 * ranges, because Hermes does not read \p{...} everywhere.
 */
function drawableText(text) {
  return Array.from(text)
    .filter((char) => {
      const code = char.codePointAt(0);
      return code < 0x0590 || (code >= 0x1e00 && code < 0x2300 && code !== 0x200d) || code === 0xfffd;
    })
    .join('')
    .replace(/ {2,}/g, ' ')
    .replace(/^ +| +$/gm, '');
}

/**
 * Share of the frame width text may use when auto-fitting — 95%, leaving 2.5% at each
 * edge. It was 90%, and on top of a width estimate that ran wide, that left roughly a
 * centimetre of dead space either side on a phone; this is half the old margin.
 */
const FIT_WIDTH = 0.95;

/**
 * Font size that fits the frame, when the block asks for it.
 *
 * ffmpeg's drawtext cannot size itself, so the widest line is measured here. For the
 * bundled faces that is exact — each glyph's real advance width, added up. The system
 * faces have no table and fall back to an average per face, which is an estimate.
 */
function autoFitSize(text, frameWidth, requested, font = DEFAULTS.font) {
  const lines = text.split('\n');
  const widestEm = lines.reduce((max, line) => {
    const measured = lineWidthEm(line, font);
    const em = measured === null ? line.length * (ADVANCE_RATIO[font] || 0.55) : measured;
    return Math.max(max, em);
  }, 0);
  if (widestEm === 0) return requested;

  const fitted = Math.floor((frameWidth * FIT_WIDTH) / widestEm);
  // Never enlarges past what was asked for: auto-fit is there to stop overflow, not to
  // blow a short line up to fill the frame.
  return Math.max(12, Math.min(requested, fitted));
}

/**
 * What auto-fit measures against.
 *
 * The part number counts: a block showing only "Part 12" still has to fit, and one whose
 * own text is short but whose part line is long would otherwise be sized on the short
 * half alone. A representative number rather than the real one, so every clip in a job
 * is sized alike — text that shrank at part 100 but not at part 9 would read worse than
 * text that is very slightly conservative throughout.
 */
function fitTextFor({ text, showPart }) {
  const lines = [];
  if (text) lines.push(text);
  if (showPart) lines.push('Part 88');
  return lines.join('\n');
}

/**
 * One block, cleaned. `frameWidth` and `defaultSize` come from the output geometry, so
 * the same block auto-fits differently for a 1080-wide clip than a 720-wide one.
 */
function sanitizeBlock(raw = {}, { frameWidth, defaultSize }) {
  const text = sanitizeText(drawableText(String(raw.text ?? '')));
  const showPart = Boolean(raw.showPart);
  const hasCoords = Number.isFinite(Number(raw.x)) && Number.isFinite(Number(raw.y));
  const requested = clampNumber(raw.fontSize, 8, 400, defaultSize);
  const autoFit = raw.autoFit === undefined ? DEFAULTS.autoFit : Boolean(raw.autoFit);
  const font = FONTS.includes(raw.font) ? raw.font : DEFAULTS.font;

  return {
    text,
    showPart,
    everyPart: raw.everyPart === undefined ? DEFAULTS.everyPart : Boolean(raw.everyPart),
    font,
    autoFit,
    fontSize: autoFit ? autoFitSize(fitTextFor({ text, showPart }), frameWidth, requested, font) : requested,
    x: hasCoords ? clampNumber(raw.x, 0, 100, null) : null,
    y: hasCoords ? clampNumber(raw.y, 0, 100, null) : null,
    position: raw.position === 'top' || raw.position === 'center' ? raw.position : 'bottom',
    color: sanitizeColor(raw.color, DEFAULTS.color),
    strokeColor: sanitizeColor(raw.strokeColor, DEFAULTS.strokeColor),
    strokeWidth: clampNumber(raw.strokeWidth, 0, 20, DEFAULTS.strokeWidth),
    boxColor: sanitizeColor(raw.boxColor, DEFAULTS.boxColor),
    boxOpacity: clampNumber(raw.boxOpacity, 0, 1, DEFAULTS.boxOpacity),
    align: ['left', 'center', 'right'].includes(raw.align) ? raw.align : DEFAULTS.align,
    opacity: clampNumber(raw.opacity, 0, 1, DEFAULTS.opacity),
    // When the block appears, in seconds from the start of the clip.
    startSec: clampNumber(raw.startSec, 0, MAX_SECONDS, DEFAULTS.startSec),
    // How long it stays. 0 means "until the clip ends" — the same "0 is unlimited"
    // meaning a key's split count already has, and the only way to caption a clip
    // longer than the old sixty-second ceiling allowed.
    //
    // A negative falls back to the default rather than clamping to 0: clamping would
    // turn a typo into "shown forever", which is the loudest possible reading of a
    // value that means nothing.
    seconds: duration(raw.seconds),
  };
}

/**
 * Whatever a client sent, as a list of blocks.
 *
 * Accepts three shapes, because three generations of client exist and all of them are
 * still in people's hands: the list, the single `overlay` object the current app and
 * site send, and the same object wrapped in `{ enabled }`. A job saved by the old app
 * must keep rendering exactly as it did.
 */
function sanitizeOverlays(raw, { frameWidth = 1080, defaultSize = 60 } = {}) {
  if (!raw) return [];

  const list = Array.isArray(raw) ? raw : Array.isArray(raw.blocks) ? raw.blocks : [raw];

  return list
    .filter((entry) => entry && entry.enabled !== false)
    .slice(0, MAX_BLOCKS)
    .map((entry) => sanitizeBlock(entry, { frameWidth, defaultSize }))
    // A block with neither words nor a part number draws nothing, and an empty drawtext
    // still costs a full re-encode of every clip.
    .filter((block) => block.text.length > 0 || block.showPart);
}

/**
 * How many blocks a stored job actually draws.
 *
 * Jobs exist in three shapes — a list, the single `{ enabled }` object older clients
 * post, and nothing at all — and this answers for all of them, because it decides
 * whether a job made months ago still reads as "with text".
 */
function countBlocks(overlay) {
  if (!overlay) return 0;
  if (Array.isArray(overlay)) return overlay.filter((block) => block && block.enabled !== false).length;
  return overlay.enabled === false ? 0 : 1;
}

/**
 * What gets stored on a job.
 *
 * Deliberately NOT sanitised here: sanitising needs the output geometry, which is not
 * known until the job runs, and doing it twice under different assumptions is how a
 * preview and the finished clip end up disagreeing. This only decides whether there is
 * anything to draw at all.
 */
function acceptOverlay(raw) {
  if (!raw) return null;
  if (Array.isArray(raw)) {
    const kept = raw.filter((block) => block && block.enabled !== false);
    return kept.length > 0 ? kept : null;
  }
  return raw.enabled === false ? null : raw;
}

/**
 * The ffmpeg `enable` expression for a block's timing, or null for "always on".
 *
 * Shared so the phone and the server time text identically. Returning null rather than
 * an always-true expression keeps the filter string shorter for the common case, and
 * `between` is inclusive at both ends, which is what "shown from 2s for 3s" means to
 * the person who typed it.
 */
function enableExprFor(block) {
  const start = block.startSec || 0;
  const seconds = block.seconds || 0;

  if (seconds <= 0) {
    return start > 0 ? `gte(t,${start})` : null;
  }
  if (start <= 0) return `lt(t,${seconds})`;
  return `between(t,${start},${start + seconds})`;
}

/**
 * The literal text for one block on one clip, or null when it does not appear there.
 *
 * "Part N" goes on its own line rather than being appended to the sentence: joined with
 * a space it read as "Watch till the end Part 12", which is not what anybody typed.
 */
function textForClip(block, partNumber) {
  if (!block.everyPart && partNumber !== 1) return null;

  const lines = [];
  if (block.text) lines.push(block.text);
  if (block.showPart) lines.push(`Part ${partNumber}`);

  const joined = lines.join('\n');
  return joined.length > 0 ? joined : null;
}

module.exports = {
  MAX_BLOCKS,
  MAX_TEXT_CHARS,
  MAX_LINES,
  FONTS,
  DEFAULTS,
  sanitizeOverlays,
  sanitizeBlock,
  sanitizeText,
  drawableText,
  autoFitSize,
  fitTextFor,
  textForClip,
  enableExprFor,
  MAX_SECONDS,
  countBlocks,
  acceptOverlay,
};
