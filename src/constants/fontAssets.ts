/**
 * The bundled typefaces, as things ffmpeg can open.
 *
 * Metro needs a literal `require` per file to bundle an asset at all — a path built at
 * runtime resolves to nothing — so the map is written out longhand. It is the app-side
 * half of `shared/fonts.js`, which names the same faces for the server.
 *
 * A bundled asset lives inside the APK, where ffmpeg cannot reach it. `downloadAsync`
 * unpacks it to a real file and `localUri` is that file's path; both are cached after
 * the first call, so the cost is paid once per face per run rather than per clip.
 */
import { Asset } from 'expo-asset';

const MODULES: Record<string, number> = {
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

/** Resolved paths, kept for the life of the process. */
const cache = new Map<string, string | null>();

/**
 * A filesystem path for one bundled face, or null if it could not be unpacked.
 *
 * Null is a real answer, not an error: a face that will not unpack should fall back to
 * a system font, because losing a typeface is a smaller failure than losing the export.
 */
export async function bundledFontPath(name: string): Promise<string | null> {
  if (cache.has(name)) return cache.get(name) ?? null;

  const module = MODULES[name];
  if (module === undefined) {
    cache.set(name, null);
    return null;
  }

  try {
    const asset = Asset.fromModule(module);
    if (!asset.localUri) await asset.downloadAsync();
    const uri = asset.localUri ?? null;
    const resolved = uri ? uri.replace(/^file:\/\//, '') : null;
    cache.set(name, resolved);
    return resolved;
  } catch {
    cache.set(name, null);
    return null;
  }
}

/** Whether this face is one we ship, as opposed to one the device already has. */
export function isBundledFont(name: string): boolean {
  return name in MODULES;
}
