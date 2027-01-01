/**
 * The typefaces a text block can choose, and where each platform finds them.
 *
 * The same names mean the same faces on the server and on the phone, because a clip cut
 * on the server and one cut on the device have to look alike — somebody who previews on
 * their phone and then sends the job to the server is entitled to get back what they
 * designed.
 *
 * Two kinds of entry:
 *
 *   `file`  — bundled with the app and committed to the repo, under assets/fonts. These
 *             are the display faces; nothing ships them, so we do.
 *   lists   — already present on the platform (Android's /system/fonts, the server's
 *             fonts-roboto and fonts-noto-core). Shipping copies of Roboto inside the
 *             APK would add megabytes for a face already on every device.
 *
 * Every candidate list ends somewhere that exists on a bare system: a missing font must
 * degrade to a different font, never to a failed export.
 */
'use strict';

/** Bundled faces, in the order they should be offered. */
const BUNDLED = {
  bebas: { label: 'Bebas Neue', file: 'BebasNeue-Regular.ttf', note: 'Cinematic, bold, clean', ratio: 0.38 },
  anton: { label: 'Anton', file: 'Anton-Regular.ttf', note: 'Heavy, powerful, aggressive', ratio: 0.45 },
  teko: { label: 'Teko Bold', file: 'Teko-Bold.ttf', note: 'Anime poster, tight', ratio: 0.36 },
  cinzel: { label: 'Cinzel Bold', file: 'Cinzel-Bold.ttf', note: 'Royal, legendary, elegant', ratio: 0.58 },
  rajdhani: { label: 'Rajdhani Bold', file: 'Rajdhani-Bold.ttf', note: 'Futuristic, sharp, tech', ratio: 0.44 },
  oswald: { label: 'Oswald Bold', file: 'Oswald-Bold.ttf', note: 'Tall, cinematic, serious', ratio: 0.42 },
  montserrat: { label: 'Montserrat ExtraBold', file: 'Montserrat-ExtraBold.ttf', note: 'Modern, premium, clean', ratio: 0.6 },
  'montserrat-medium': { label: 'Montserrat Medium', file: 'Montserrat-Medium.ttf', note: 'Clean subtitle', ratio: 0.56 },
  cormorant: { label: 'Cormorant Garamond', file: 'CormorantGaramond-Bold.ttf', note: 'Emotional, artistic', ratio: 0.47 },
  bangers: { label: 'Bangers', file: 'Bangers-Regular.ttf', note: 'Comic, crazy, energetic', ratio: 0.42 },
  blackops: { label: 'Black Ops One', file: 'BlackOpsOne-Regular.ttf', note: 'Dark, brutal, distorted', ratio: 0.55 },
};

/** Faces already on both platforms. */
const SYSTEM = {
  sans: {
    label: 'Sans',
    note: 'Plain and readable',
    ratio: 0.52,
    android: ['/system/fonts/Roboto-Regular.ttf', '/system/fonts/NotoSans-Regular.ttf'],
    server: [
      '/usr/share/fonts/truetype/roboto/unhinted/RobotoTTF/Roboto-Regular.ttf',
      '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    ],
  },
  'sans-bold': {
    label: 'Sans Bold',
    note: 'The default',
    ratio: 0.55,
    android: ['/system/fonts/Roboto-Bold.ttf', '/system/fonts/NotoSans-Bold.ttf'],
    server: [
      '/usr/share/fonts/truetype/roboto/unhinted/RobotoTTF/Roboto-Bold.ttf',
      '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    ],
  },
  serif: {
    label: 'Serif',
    note: 'Classic',
    ratio: 0.52,
    android: ['/system/fonts/NotoSerif-Bold.ttf', '/system/fonts/NotoSerif-Regular.ttf'],
    server: [
      '/usr/share/fonts/truetype/noto/NotoSerif-Bold.ttf',
      '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf',
    ],
  },
  mono: {
    label: 'Mono',
    note: 'Typewriter',
    ratio: 0.6,
    android: ['/system/fonts/DroidSansMono.ttf', '/system/fonts/NotoSansMono-Regular.ttf'],
    server: [
      '/usr/share/fonts/truetype/noto/NotoSansMono-Bold.ttf',
      '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf',
    ],
  },
};

const FONT_PATHS = { ...BUNDLED, ...SYSTEM };

/** The order the picker shows them in: the display faces first, plain ones after. */
const FONT_ORDER = [...Object.keys(BUNDLED), ...Object.keys(SYSTEM)];

/**
 * How wide a character is relative to its point size, per face.
 *
 * Auto-fit needs this to guess whether a line will overflow before ffmpeg draws it.
 * These vary enormously — Teko is barely half the width of Montserrat at the same size —
 * so one shared number fitted the condensed faces far smaller than they needed to be.
 */
const ADVANCE_RATIO = Object.fromEntries(
  Object.entries(FONT_PATHS).map(([name, entry]) => [name, entry.ratio])
);

/**
 * The first candidate that exists, or null.
 *
 * `exists` is passed in rather than imported: the server asks the filesystem and the app
 * asks expo-file-system, and this module has no business knowing about either. For a
 * bundled face, `bundledDir` says where the copies live on this platform.
 */
function resolveFont(name, platform, exists, bundledDir) {
  const entry = FONT_PATHS[name] || FONT_PATHS['sans-bold'];

  if (entry.file) {
    if (!bundledDir) return null;
    const candidate = `${bundledDir.replace(/[\\/]+$/, '')}/${entry.file}`;
    try {
      if (exists(candidate)) return candidate;
    } catch {
      // Unreadable — fall through to ffmpeg's own default rather than failing the clip.
    }
    return null;
  }

  for (const candidate of entry[platform] || []) {
    try {
      if (exists(candidate)) return candidate;
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

module.exports = { FONT_PATHS, BUNDLED, SYSTEM, FONT_ORDER, ADVANCE_RATIO, resolveFont };
