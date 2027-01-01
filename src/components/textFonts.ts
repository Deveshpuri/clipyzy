/**
 * The bundled typefaces, as React Native font families — for the on-screen preview only.
 *
 * `src/constants/fontAssets.ts` hands ffmpeg a filesystem path for the same files; RN's
 * `<Text>` instead needs them registered as font families through `expo-font`'s
 * `useFonts`, so the block editor and the placement preview show the real typeface
 * instead of the system default. Metro resolves `require()` calls statically, so this
 * has to be its own literal list — a path built at runtime, or one borrowed from
 * `fontAssets.ts`, would not bundle.
 *
 * Keys match the font ids in `shared/fonts.js` exactly, so `fontFamilyFor` can hand a
 * block's `font` straight to `useFonts` as the family name once it has loaded.
 */
export const BUNDLED_FONT_MODULES: Record<string, number> = {
  bebas: require('../../assets/fonts/BebasNeue-Regular.ttf'),
  anton: require('../../assets/fonts/Anton-Regular.ttf'),
  teko: require('../../assets/fonts/Teko-Bold.ttf'),
  cinzel: require('../../assets/fonts/Cinzel-Bold.ttf'),
  rajdhani: require('../../assets/fonts/Rajdhani-Bold.ttf'),
  oswald: require('../../assets/fonts/Oswald-Bold.ttf'),
  montserrat: require('../../assets/fonts/Montserrat-ExtraBold.ttf'),
  'montserrat-medium': require('../../assets/fonts/Montserrat-Medium.ttf'),
  cormorant: require('../../assets/fonts/CormorantGaramond-Bold.ttf'),
  bangers: require('../../assets/fonts/Bangers-Regular.ttf'),
  blackops: require('../../assets/fonts/BlackOpsOne-Regular.ttf'),
};

/**
 * RN's generic family names for the faces we don't bundle — `shared/fonts.js`'s `SYSTEM`
 * entries, which are already on the device. `undefined` leaves RN's own default in place.
 */
const SYSTEM_FONT_FAMILY: Record<string, string | undefined> = {
  sans: undefined,
  'sans-bold': undefined,
  serif: 'serif',
  mono: 'monospace',
};

/**
 * The RN `fontFamily` to draw a block's chosen face with.
 *
 * Falls back to `undefined` (RN's default) whenever the real face isn't ready yet —
 * before `useFonts` resolves, or for a bundled id that somehow isn't in the map above —
 * so the preview never renders with a missing-glyph box or a thrown error, just a
 * plainer stand-in until the truetype file is actually loaded.
 */
export function fontFamilyFor(fontId: string, bundledLoaded: boolean): string | undefined {
  if (fontId in BUNDLED_FONT_MODULES) return bundledLoaded ? fontId : undefined;
  return SYSTEM_FONT_FAMILY[fontId];
}
