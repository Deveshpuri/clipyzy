/**
 * The texts burned into each clip: which fonts there are, what a page may ask for, and the
 * ffmpeg clause that draws one.
 *
 * Sizes and positions are shares of the frame, never pixels, so a text looks the same in
 * the small preview and in any output size. The page draws its preview from the same font
 * files with the same rules (`drawBurn` in public/index.html): change both together.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { BUNDLED } = require('../../shared/fonts');
const { sanitizeText } = require('../../shared/overlays');

const WINDOWS_FONTS = path.join(process.env.SystemRoot || 'C:\\Windows', 'Fonts');
const BUNDLED_FONTS = path.join(__dirname, '..', '..', 'assets', 'fonts');

/** Fonts already on the computer, offered only where they exist. */
const INSTALLED = {
  arial: { label: 'Arial', file: 'arial.ttf' },
  'arial-black': { label: 'Arial Black', file: 'ariblk.ttf' },
  impact: { label: 'Impact', file: 'impact.ttf' },
  georgia: { label: 'Georgia Bold', file: 'georgiab.ttf' },
  comic: { label: 'Comic Sans', file: 'comic.ttf' },
};

/** ffmpeg can't read files inside the packaged app, so each font is copied out once. */
function bundledFile(name) {
  const source = path.join(BUNDLED_FONTS, name);
  if (!process.pkg) return source;
  const target = path.join(os.tmpdir(), 'split-video-bin', 'fonts', name);
  if (!fs.existsSync(target)) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const partial = `${target}.${process.pid}.part`;
    fs.writeFileSync(partial, fs.readFileSync(source));
    fs.renameSync(partial, target);
  }
  return target;
}

/** Every usable font by id: `{ label, file }`. */
const FONTS = new Map();
function addFont(id, label, find) {
  try {
    const file = find();
    if (file && fs.existsSync(file)) FONTS.set(id, { label, file });
  } catch { /* offered without it */ }
}
addFont('arial', INSTALLED.arial.label, () => path.join(WINDOWS_FONTS, INSTALLED.arial.file));
for (const [id, font] of Object.entries(BUNDLED)) addFont(id, font.label, () => bundledFile(font.file));
for (const [id, font] of Object.entries(INSTALLED)) {
  if (id !== 'arial') addFont(id, font.label, () => path.join(WINDOWS_FONTS, font.file));
}

/**
 * What can't be drawn and is left out: emojis, which text fonts have no shape for, and
 * scripts such as Hindi, whose letters join. drawtext shapes everything as Latin, so those
 * came out broken ("namaste" lost its joined letters).
 */
const UNDRAWABLE = /(?![\u00A9\u00AE\u2122])[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u200D\uFE0F]|[^\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}\p{Script=Inherited}]/gu;

function within(value, min, max, fallback) {
  const number = Number(value);
  return value !== null && value !== '' && Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}
const colour = (value, fallback) => (/^#[0-9a-f]{6}$/i.test(value) ? value : fallback);
const PRESET_Y = { top: 10, center: 50, bottom: 87 };

/** A page's text made safe for a filtergraph, or null when it would draw nothing. */
function sanitizeOverlay(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const text = sanitizeText(raw.text).replace(/\n+/g, ' ').replace(UNDRAWABLE, '').replace(/ {2,}/g, ' ').trim().slice(0, 200);
  const showPart = Boolean(raw.showPart);
  if (!text && !showPart) return null;
  return {
    text,
    showPart,
    font: FONTS.has(raw.font) ? raw.font : FONTS.keys().next().value,
    /** Font size, as a percentage of the frame's height. */
    size: within(raw.size, 1, 30, 4),
    /** Where the middle of the text goes, as percentages of the frame. */
    x: within(raw.x, 0, 100, 50),
    y: within(raw.y, 0, 100, PRESET_Y[raw.position] || PRESET_Y.bottom),
    color: colour(raw.color, '#ffffff'),
    /** Outline thickness, as a percentage of the font size. */
    stroke: within(raw.stroke, 0, 12, 3),
    strokeColor: colour(raw.strokeColor, '#000000'),
    boxOpacity: within(raw.boxOpacity, 0, 100, 45),
    boxColor: colour(raw.boxColor, '#000000'),
    // 0 keeps the text on screen for the whole clip.
    seconds: within(raw.seconds, 0, 600, 3),
  };
}

/** What one clip shows: the text, then its part number on the same line. */
function textForClip(overlay, part) {
  return [overlay.text, overlay.showPart ? `Part ${part}` : ''].filter(Boolean).join(' ');
}

/** Escapes a path for use inside a quoted filtergraph option. */
function filterPath(value) {
  return value.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "'\\''");
}

/** `drawtext` clause burning one text into a clip of this height. */
function buildDrawText(overlay, frameHeight) {
  const fontSize = Math.max(8, Math.round((frameHeight * overlay.size) / 100));
  const stroke = Math.round((fontSize * overlay.stroke) / 100);
  const font = FONTS.get(overlay.font);
  // Commas separate filters, so the ones inside an expression are escaped.
  const centred = (frame, text, percent) => `max(0\\,min(${frame}-${text}\\,${frame}*${percent.toFixed(2)}/100-${text}/2))`;
  return [
    `drawtext=textfile='${filterPath(overlay.textFilePath)}'`,
    ...(font ? [`fontfile='${filterPath(font.file)}'`] : []),
    // The text is literal; without this a `%` is read as a template.
    'expansion=none',
    `fontsize=${fontSize}`,
    `fontcolor=${overlay.color}`,
    ...(stroke > 0 ? [`borderw=${stroke}`, `bordercolor=${overlay.strokeColor}`] : []),
    ...(overlay.boxOpacity > 0
      ? ['box=1', `boxcolor=${overlay.boxColor}@${(overlay.boxOpacity / 100).toFixed(2)}`, `boxborderw=${Math.round(fontSize * 0.15)}`]
      : []),
    `x=${centred('w', 'text_w', overlay.x)}`,
    `y=${centred('h', 'text_h', overlay.y)}`,
    ...(overlay.seconds > 0 ? [`enable='lt(t,${overlay.seconds})'`] : []),
  ].join(':');
}

module.exports = { FONTS, sanitizeOverlay, textForClip, buildDrawText };
