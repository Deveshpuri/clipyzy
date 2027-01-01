import { FFprobeKit } from '@apescoding/ffmpeg-kit-react-native';

/**
 * A source video's audio tracks, read with the on-device ffprobe.
 *
 * Multi-language releases carry several: the file this was built for has English AAC,
 * Japanese AAC and Hindi E-AC-3 flagged default. Which one ends up in the clips used to
 * be ffmpeg's guess (the most channels, then the first stream), not the person's choice.
 *
 * `index` is the position among AUDIO streams — ffmpeg's `a:N` — which is what the
 * on-device engine maps and what a server job sends as `audioTrack`. The same numbering
 * the website uses, so a choice means the same thing everywhere.
 */
export type AudioTrackInfo = {
  index: number;
  language: string;
  languageLabel: string;
  name: string;
  codec: string;
  channels: number;
  channelLabel: string;
  isDefault: boolean;
};

/** What a job carries: a track index, 'none' for silent clips, or null for the file's default. */
export type AudioChoice = number | 'none' | null;

const CODECS: Record<string, string> = {
  aac: 'AAC',
  ac3: 'AC-3',
  eac3: 'E-AC-3',
  opus: 'Opus',
  vorbis: 'Vorbis',
  flac: 'FLAC',
  dts: 'DTS',
  truehd: 'TrueHD',
  mp3: 'MP3',
  mp2: 'MP2',
  pcm_s16le: 'PCM',
};

// Hermes has no Intl.DisplayNames, so the common codes are spelled out here. Anything
// else shows as its code rather than a guess.
const LANGUAGES: Record<string, string> = {
  eng: 'English', en: 'English', hin: 'Hindi', hi: 'Hindi', jpn: 'Japanese', ja: 'Japanese',
  tam: 'Tamil', ta: 'Tamil', tel: 'Telugu', te: 'Telugu', mal: 'Malayalam', ml: 'Malayalam',
  kan: 'Kannada', kn: 'Kannada', ben: 'Bengali', bn: 'Bengali', mar: 'Marathi', mr: 'Marathi',
  urd: 'Urdu', ur: 'Urdu', pan: 'Punjabi', pa: 'Punjabi', guj: 'Gujarati', gu: 'Gujarati',
  kor: 'Korean', ko: 'Korean', chi: 'Chinese', zho: 'Chinese', zh: 'Chinese',
  spa: 'Spanish', es: 'Spanish', fre: 'French', fra: 'French', fr: 'French',
  ger: 'German', deu: 'German', de: 'German', ita: 'Italian', it: 'Italian',
  por: 'Portuguese', pt: 'Portuguese', rus: 'Russian', ru: 'Russian', ara: 'Arabic', ar: 'Arabic',
  tur: 'Turkish', tr: 'Turkish', ind: 'Indonesian', id: 'Indonesian', tha: 'Thai', th: 'Thai',
  vie: 'Vietnamese', vi: 'Vietnamese',
};

function languageLabel(code: string): string {
  const clean = code.trim().toLowerCase();
  if (!clean || clean === 'und') return 'Unknown language';
  return LANGUAGES[clean] ?? clean.toUpperCase();
}

function channelLabel(n: number): string {
  if (n === 1) return 'Mono';
  if (n === 2) return 'Stereo';
  if (n === 6) return '5.1';
  if (n === 8) return '7.1';
  return n ? `${n} ch` : '';
}

/** Two-letter form of a language code, for matching the video player's own track list. */
export function shortLanguage(code: string): string {
  const clean = code.trim().toLowerCase();
  const pairs: Record<string, string> = {
    eng: 'en', hin: 'hi', jpn: 'ja', tam: 'ta', tel: 'te', mal: 'ml', kan: 'kn', ben: 'bn',
    mar: 'mr', urd: 'ur', pan: 'pa', guj: 'gu', kor: 'ko', chi: 'zh', zho: 'zh', spa: 'es',
    fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', ita: 'it', por: 'pt', rus: 'ru', ara: 'ar',
    tur: 'tr', ind: 'id', tha: 'th', vie: 'vi',
  };
  return pairs[clean] ?? clean;
}

/** Lists the audio tracks of the file at `path` (a plain filesystem path, not file://). */
export async function probeAudioTracks(path: string): Promise<AudioTrackInfo[]> {
  try {
    const session = await FFprobeKit.getMediaInformation(path);
    const streams = session.getMediaInformation()?.getStreams() ?? [];
    const tracks = streams
      .filter((s) => s.getType() === 'audio')
      .map((stream, index): AudioTrackInfo => {
        // These accessors exist at runtime (src/index.js) but the type the compiler
        // resolves for getStreams() omits them, so they are named here.
        const s = stream as unknown as {
          getCodec(): string;
          getTags(): Record<string, string> | undefined;
          getProperty(key: string): unknown;
          getNumberProperty(key: string): number | undefined;
        };
        const tags = s.getTags() ?? {};
        const disposition = (s.getProperty('disposition') ?? {}) as Record<string, number>;
        const codec = String(s.getCodec() ?? '');
        const channels = Number(s.getNumberProperty('channels')) || 0;
        const language = String(tags.language ?? tags.LANGUAGE ?? 'und');
        return {
          index,
          language,
          languageLabel: languageLabel(language),
          name: String(tags.title ?? tags.TITLE ?? ''),
          codec: CODECS[codec] ?? codec.toUpperCase(),
          channels,
          channelLabel: channelLabel(channels),
          isDefault: disposition.default === 1,
        };
      });
    // Nothing flagged: the first track is what every player plays.
    if (tracks.length && !tracks.some((t) => t.isDefault)) tracks[0].isDefault = true;
    return tracks;
  } catch {
    return [];
  }
}

/** The track a choice resolves to, or null for "no audio". Mirrors the server's audioMapFor. */
export function resolveAudioIndex(tracks: AudioTrackInfo[] | null, choice: AudioChoice): number | null {
  if (choice === 'none') return null;
  const list = tracks ?? [];
  if (typeof choice === 'number' && choice >= 0 && choice < list.length) return choice;
  const flagged = list.findIndex((t) => t.isDefault);
  return flagged >= 0 ? flagged : 0;
}
