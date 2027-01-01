/**
 * Real, on-device FFmpeg export: cuts each computed segment out of the
 * imported source video and re-encodes it into the chosen aspect ratio +
 * background fill, in a single ffmpeg pass per clip.
 *
 * Engine: `com.antonkarpenko:ffmpeg-kit-full-gpl:2.2.1` (libx264 + filter_complex),
 * wired in via the `@apescoding/ffmpeg-kit-react-native` JS wrapper with a Gradle
 * dependency-substitution config plugin (see `plugins/withFfmpegKitFullGpl.js`) —
 * the wrapper's default `com.arthenica:ffmpeg-kit-https` coordinate no longer
 * resolves on Maven Central, so it is redirected to the full-gpl republish.
 */
import { probeAudioTracks, resolveAudioIndex } from './audioTracks';
import { Directory, File, Paths } from 'expo-file-system';
import {
  FFmpegKit,
  FFprobeKit,
  ReturnCode,
  type FFmpegSession,
  type Statistics,
} from '@apescoding/ffmpeg-kit-react-native';

import type { Aspect, Background, OverlayPosition } from '@/store/useAppStore';
import { bundledFontPath } from '@/constants/fontAssets';
// The block model and the font table live in shared/ so this file and the server agree
// on what a block means; disagreeing would make a device clip differ from a server one.
import * as overlayModel from '../../shared/overlays';
import * as sharedFonts from '../../shared/fonts';
import { availableMemory } from '../../modules/export-service';
import { createLaneTuner, laneBytes } from '../../shared/laneTuner';
import { detectFraming, fillFilter, type Framing } from '../../shared/framing';
import {
  SMALL_AUDIO_BITRATE,
  SMALL_SCALE,
  SMALL_VIDEO_BITRATE,
  targetDims,
  tooBigToCopy,
  type OutputSize,
} from '../../shared/outputSize';

/** One text block as the editor holds it, before sanitising. */
export type OverlayInput = {
  text: string;
  showPart?: boolean;
  everyPart?: boolean;
  font?: string;
  autoFit?: boolean;
  position?: OverlayPosition;
  startSec?: number;
  seconds?: number;
  x?: number | null;
  y?: number | null;
  fontSize?: number | null;
  color?: string;
  strokeColor?: string;
  strokeWidth?: number;
  boxColor?: string;
  boxOpacity?: number;
  align?: 'left' | 'center' | 'right';
  opacity?: number;
};
import { clipsDirectory } from '@/utils/clipsDirectory';
import {
  boundaryCharCount,
  sanitizeTitle,
  uniformClipLength,
  MAX_BOUNDARY_CHARS,
  type Segment,
} from '@/utils/segments';

// Re-exported because the Import screen previews clip names from here.
export { sanitizeTitle };

type Filter = { flag: '-vf' | '-filter_complex'; value: string };

/** Rounds both dimensions down to even, which yuv420p requires and odd sources break. */
const EVEN_DIMS = 'scale=trunc(iw/2)*2:trunc(ih/2)*2';

/** Resolved per-clip overlay settings handed to the ffmpeg argument builder. */
export type OverlayConfig = {
  /** Absolute path of the file holding this clip's text (avoids drawtext escaping rules). */
  textFilePath: string;
  position: OverlayPosition;
  /** When the block appears, seconds from the clip's start. */
  startSec: number;
  /** How long it stays. 0 means "until the clip ends". */
  seconds: number;
  /** Empty string means "let ffmpeg choose", which still draws text. */
  fontFile: string;
  fontSize: number;
  /** Free-placement centre, percent of frame (0..100). Both present → overrides `position`. */
  x: number | null;
  y: number | null;
  color: string;
  /** 0 disables the outline. */
  strokeWidth: number;
  strokeColor: string;
  /** 0..1; 0 removes the background box. */
  boxOpacity: number;
  boxColor: string;
  align: 'left' | 'center' | 'right';
  opacity: number;
  /** Padding of the background box, in pixels. */
  boxPadding: number;
};

/**
 * Android ships Roboto on effectively every device; the others are fallbacks for
 * ROMs that renamed it. drawtext needs a real font file — it can't use a family name
 * without fontconfig being configured.
 */
const FONT_CANDIDATES = [
  '/system/fonts/Roboto-Regular.ttf',
  '/system/fonts/NotoSans-Regular.ttf',
  '/system/fonts/DroidSans.ttf',
];

function resolveFontFile(): string {
  for (const path of FONT_CANDIDATES) {
    try {
      if (new File(`file://${path}`).exists) return path;
    } catch {
      // Unreadable path — try the next candidate.
    }
  }
  return FONT_CANDIDATES[0];
}

type SourceVideo = { width: number; height: number; codec: string; durationSec: number; fps: number };

/** Frames a second from ffprobe's "30000/1001", or 30 when it makes no sense. */
function frameRate(value: string | undefined): number {
  const [n, d] = String(value ?? '').split('/').map(Number);
  const fps = n / (d || 1);
  return fps >= 1 && fps <= 240 ? fps : 30;
}

/** True when the stream is stored sideways, as phone cameras do for portrait video. */
function isTurned(sideData: unknown, tags: Record<string, unknown> | undefined): boolean {
  const entries = Array.isArray(sideData) ? (sideData as { rotation?: number }[]) : [];
  const rotation = Number(entries.find((entry) => entry?.rotation)?.rotation ?? tags?.rotate ?? 0);
  return Math.abs(rotation) % 180 === 90;
}

/** Reads the source as displayed: text size, bitrate and framing all depend on it. */
async function probeVideo(path: string): Promise<SourceVideo | null> {
  try {
    const session = await FFprobeKit.getMediaInformation(path);
    const info = session.getMediaInformation();
    const streams = info?.getStreams() ?? [];
    for (const stream of streams) {
      const height = stream.getHeight();
      const width = stream.getWidth();
      if (typeof height === 'number' && height > 0) {
        const stored = typeof width === 'number' && width > 0 ? width : Math.round((height * 16) / 9);
        // The package's typings leave these two out, though the class has them.
        const details = stream as unknown as {
          getProperty(key: string): unknown;
          getTags(): Record<string, unknown> | undefined;
        };
        const turned = isTurned(details.getProperty('side_data_list'), details.getTags());
        return {
          width: turned ? height : stored,
          height: turned ? stored : height,
          codec: String(stream.getCodec() ?? '').toLowerCase(),
          durationSec: Number(info?.getDuration()) || 0,
          fps: frameRate(stream.getAverageFrameRate()),
        };
      }
    }
  } catch {
    // Fall through to the caller's default.
  }
  return null;
}

/**
 * Builds the `drawtext` clause that burns the intro text in for the first
 * `seconds` of the clip. Text comes from a file so a user-supplied title can
 * contain `:` `,` `'` and friends without breaking filtergraph parsing.
 *
 * Without a chosen colour, the outline and box fall back to black.
 */
function buildDrawText(overlay: OverlayConfig): string {
  const parts = [`drawtext=textfile=${overlay.textFilePath}`];

  // Omitted rather than passed empty when no file resolved: `fontfile=` with nothing
  // after it is a parse error, where leaving it out simply uses ffmpeg's own default.
  if (overlay.fontFile) parts.push(`fontfile=${overlay.fontFile}`);

  parts.push(`fontsize=${overlay.fontSize}`, `fontcolor=${overlay.color}@${overlay.opacity}`);

  if (overlay.strokeWidth > 0) {
    parts.push(`borderw=${overlay.strokeWidth}`, `bordercolor=${overlay.strokeColor}@${overlay.opacity}`);
  }
  if (overlay.boxOpacity > 0) {
    parts.push('box=1', `boxcolor=${overlay.boxColor}@${overlay.boxOpacity}`, `boxborderw=${overlay.boxPadding}`);
  }
  parts.push(`text_align=${overlay.align}`);

  // x/y present → free placement (drag). Absent → the original 3-slot behaviour.
  // Commas inside the expression are filtergraph separators, so they're escaped —
  // same as the server's version of this same clamp.
  if (overlay.x !== null && overlay.y !== null) {
    parts.push(`x=max(0\\,min(w-text_w\\,(w*${overlay.x}/100)-(text_w/2)))`);
    parts.push(`y=max(0\\,min(h-text_h\\,(h*${overlay.y}/100)-(text_h/2)))`);
  } else {
    const y =
      overlay.position === 'top'
        ? 'h*0.07'
        : overlay.position === 'center'
          ? '(h-text_h)/2'
          : 'h*0.90-text_h';
    parts.push('x=(w-text_w)/2', `y=${y}`);
  }

  // Timing comes from the shared model so the phone and the server agree on when a
  // block is on screen. Null means always, which needs no expression at all.
  const enableExpr = overlayModel.enableExprFor(overlay);
  if (enableExpr) parts.push(`enable='${enableExpr}'`);
  return parts.join(':');
}

/**
 * Trims the source to the target's shape BEFORE scaling. Without it a landscape source was
 * scaled up to ~3413x1920 only for two thirds of it to be cropped away. The framing is the
 * same: the crop is rounded outwards, so the scale+crop after it still has every pixel it
 * needs. Commas are escaped because they separate filters.
 */
function preCrop(width: number, height: number): string {
  return `crop=w=min(iw\\,2*ceil(ih*${width}/${height}/2)):h=min(ih\\,2*ceil(iw*${height}/${width}/2))`;
}

/** Builds the scale/pad/crop/blur filter for a given aspect + background, per the validated recipes. */
function buildFormatFilter(
  aspect: Aspect,
  size: OutputSize,
  background: Background,
  framing: Framing
): Filter | null {
  const dims = targetDims(aspect, size);
  if (!dims) return null; // 'original': precise re-encode cut, no scaling/format filter.

  // Already the right shape: a background would be hidden, or shrink the picture twice.
  if (framing.fills) return { flag: '-vf', value: fillFilter(framing, dims) };

  const { width: W, height: H } = dims;

  switch (background) {
    case 'black':
      // force_original_aspect_ratio=decrease fits the picture INSIDE the frame before
      // padding it. Scaling to the target width alone was fine for a landscape source but
      // overshot on anything taller than the output — a phone screen recording at 20:9
      // became 1080x2414 against a 1920-tall pad, and pad cannot shrink. ffmpeg answered
      // with "Could not open encoder", error -22, which says nothing about the real cause.
      return {
        flag: '-vf',
        value: `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(${W}-iw)/2:(${H}-ih)/2:color=black`,
      };
    case 'crop':
      return {
        flag: '-vf',
        value: `${preCrop(W, H)},scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`,
      };
    case 'blur': {
      // Blur an eighth-size copy then scale back up: boxblur cost scales with pixel count,
      // and blur already destroys detail, so the downscale cannot be seen. Same as desktop.
      const bw = Math.round(W / 16) * 2;
      const bh = Math.round(H / 16) * 2;
      const radius = size === 'small' ? 2 : 4;
      return {
        flag: '-filter_complex',
        value:
          `[0:v]split=2[bg][fg];` +
          // fast_bilinear on the background only: nothing survives the blur that a better
          // resampler could preserve. The sharp foreground keeps the default scaler.
          `[bg]${preCrop(bw, bh)},scale=${bw}:${bh}:force_original_aspect_ratio=increase:flags=fast_bilinear,` +
          `crop=${bw}:${bh},boxblur=${radius},scale=${W}:${H}:flags=fast_bilinear[b];` +
          // Fitted to both sides: scaling to the width alone cut the top and bottom off
          // anything taller than the target, such as a 20:9 screen recording.
          `[fg]scale=${W}:${H}:force_original_aspect_ratio=decrease:force_divisible_by=2[f];` +
          `[b][f]overlay=(W-w)/2:(H-h)/2`,
      };
    }
  }
}

/**
 * Combines the format filter with the optional text overlay. With 'original' aspect
 * there is no format filter, so the overlay becomes the entire chain — and its
 * presence is what forces that aspect off its stream-copy fast path.
 */
function buildFilter(
  aspect: Aspect,
  size: OutputSize,
  background: Background,
  framing: Framing,
  overlays: OverlayConfig[] = []
): Filter | null {
  const base = buildFormatFilter(aspect, size, background, framing);
  if (overlays.length === 0) return base;

  // Chained in order, so a later block draws over an earlier one — which is what the
  // order in the editor means. Same as the server's chain, so both render alike.
  const drawn = overlays.map(buildDrawText).join(',');

  // 'original' has no scaling filter, so the output inherits the source's dimensions —
  // and yuv420p cannot encode an odd width or height. A source that is 1079 wide, or any
  // of the odd sizes older cameras and downloads produce, failed here with nothing but an
  // encoder error to go on. Rounding down by a pixel is invisible and always encodable.
  if (!base) return { flag: '-vf', value: `${EVEN_DIMS},${drawn}` };
  return { flag: base.flag, value: `${base.value},${drawn}` };
}

/** Plays the source at another speed. Null everywhere means "leave it alone". */
type SpeedChange = { factor: number; video: string; audio: string } | null;

/**
 * The filters come before every other one: spare frames are dropped before any work is
 * spent on them, and text timings count in finished-clip seconds. Same as the desktop app.
 *
 * `keepPitch` stretches the sound so voices stay natural. Without it the sound is replayed
 * at another rate, like a tape: higher when faster, deeper when slower.
 */
function speedChange(factor: number, keepPitch: boolean, fps: number): SpeedChange {
  if (factor === 1) return null;
  const rate = 48000;
  return {
    factor,
    video: `setpts=PTS/${factor},fps=${fps}`,
    audio: keepPitch ? `atempo=${factor}` : `aresample=${rate},asetrate=${Math.round(rate * factor)},aresample=${rate}`,
  };
}

function withSpeed(filter: Filter | null, change: SpeedChange): Filter | null {
  if (!change) return filter;
  if (!filter) return { flag: '-vf', value: `${change.video},${EVEN_DIMS}` };
  return {
    flag: filter.flag,
    value:
      filter.flag === '-filter_complex'
        ? filter.value.replace('[0:v]', `[0:v]${change.video},`)
        : `${change.video},${filter.value}`,
  };
}

/** Strips the `file://` scheme expo-file-system uses so ffmpeg gets a plain filesystem path. */
function toFsPath(uri: string): string {
  return uri.startsWith('file://') ? uri.slice('file://'.length) : uri;
}

/**
 * Builds the argv for one ffmpeg invocation. Using an argument array (rather than a
 * single quoted command string) sidesteps shell-style quoting entirely, so uris/paths
 * containing spaces are handled safely with no manual escaping.
 */
/**
 * Scratch space for overlay text files. Deliberately NOT
 * `clipsDirectory`: that one is what the Library lists and deletes from, so temp
 * files there show up as clips and can be removed out from under a running export.
 */
const tempDirectory = new Directory(Paths.cache, 'split-temp');

function ensureTempDirectory(): void {
  if (!tempDirectory.exists) tempDirectory.create({ intermediates: true });
}

/** Video encoders in the order they are tried: hardware (fast), then software. */
const ENCODERS = ['mediacodec', 'mediacodec-yuv420p', 'libx264'] as const;
type VideoEncoder = (typeof ENCODERS)[number];

/** Clips encoded side by side once the hardware encoder has proven itself: see laneTuner. */
const START_LANES = 2;
const MAX_LANES = 4;
/** Memory left to the rest of the phone. */
const MEMORY_RESERVE = 700 * 1024 ** 2;
/** Every clip holds a decoder's worth of frames, and above full HD four would not fit in memory. */
const MAX_LANES_ABOVE_HD = 2;
const FULL_HD_PIXELS = 1920 * 1088;

const DEFAULT_BITRATE = 8_000_000;

/** 'original' keeps the source size, so 8M would starve 4K and bloat a 480p clip. */
function bitrateForSize(size: { width: number; height: number } | null): number {
  if (!size) return DEFAULT_BITRATE;
  const scaled = Math.round((DEFAULT_BITRATE * size.width * size.height) / (1920 * 1080));
  return Math.min(24_000_000, Math.max(4_000_000, scaled));
}

/** Reels and squares: a low-resolution source has no detail to spend the full 8M on. */
function bitrateForTarget(source: { width: number; height: number } | null): number {
  if (!source) return DEFAULT_BITRATE;
  const detail = Math.sqrt((source.width * source.height) / (1920 * 1080));
  return Math.round(Math.min(DEFAULT_BITRATE, Math.max(3_000_000, DEFAULT_BITRATE * detail)));
}

/**
 * Checked before a single clip is written, because running out of room halfway through
 * surfaces as an ffmpeg error code with no explanation, after the phone has already spent
 * an hour on the encode.
 *
 * `bitsPerSecond` is null for a stream copy, where clips weigh what the source does.
 * Clips move to the gallery one at a time, so only the longest one ever exists twice.
 */
function ensureSpaceFor(
  sourceUri: string,
  segments: Segment[],
  durationSec: number,
  bitsPerSecond: number | null
): void {
  const sourceBytes = sourceSizeOf(sourceUri);
  const clipSec = segments.reduce((sum, s) => sum + (s.endSec - s.startSec), 0);
  const copied = durationSec > 0 ? sourceBytes * Math.min(1, clipSec / durationSec) : sourceBytes;
  const clipBytes = bitsPerSecond === null ? copied : (clipSec * bitsPerSecond) / 8;
  const longest = segments.reduce((max, s) => Math.max(max, s.endSec - s.startSec), 0);
  const secondCopy = clipSec > 0 ? (clipBytes * longest) / clipSec : 0;
  const needed = Math.round((clipBytes + secondCopy) * 1.05) + 200 * 1024 ** 2;

  const free = Paths.availableDiskSpace;
  if (Number.isFinite(free) && free > 0 && free < needed) {
    throw new Error(
      `Not enough space on the phone. These clips need about ${formatGb(needed)} free and ` +
        `there is ${formatGb(free)}. Free some space` +
        (bitsPerSecond === null ? ' and try again.' : ', or choose Small size on the Format step.')
    );
  }
}

/**
 * Which streams go into a clip. Exactly one video and at most one audio track, chosen
 * rather than guessed: left alone ffmpeg takes the audio with the most channels, and the
 * copy path's `-map 0` took EVERY stream — every audio track, and subtitle tracks an MP4
 * cannot hold, which failed the whole export.
 */
type AudioMap = { video: string[]; audio: string[]; none: boolean };

function audioMapFor(index: number | null): AudioMap {
  if (index === null) return { video: ['-map', '0:v:0'], audio: [], none: true };
  // `?`: a source with no audio at all still splits instead of erroring.
  return { video: ['-map', '0:v:0'], audio: ['-map', `0:a:${index}?`], none: false };
}

/** AAC stereo: what Instagram, TikTok and Shorts expect. E-AC-3 or DTS copied into an
 *  MP4 often uploads silent. */
function audioOutArgs(audio: AudioMap, bitrate = '128k'): string[] {
  return audio.none ? ['-an'] : ['-c:a', 'aac', '-b:a', bitrate, '-ac', '2'];
}

function buildFfmpegArgs(params: {
  inputPath: string;
  outputPath: string;
  startSec: number;
  durSec: number;
  aspect: Aspect;
  size: OutputSize;
  background: Background;
  framing: Framing;
  encoder: VideoEncoder;
  overlays?: OverlayConfig[];
  audio: AudioMap;
  bitrate: number;
  change: SpeedChange;
}): string[] {
  const { inputPath, outputPath, startSec, durSec, aspect, size, background, framing, encoder, overlays, audio, change } = params;
  const filter = withSpeed(buildFilter(aspect, size, background, framing, overlays), change);
  const small = size === 'small' && targetDims(aspect, size) !== null;

  // Clip times are in finished-video seconds; the seek is in the source's.
  const args = ['-y', '-ss', (startSec * (change?.factor ?? 1)).toFixed(3), '-i', inputPath, '-t', durSec.toFixed(3)];

  if (!filter) {
    // No pixel transform needed ('original' aspect): stream-copy like a plain cut,
    // same as `ffmpeg -c:v copy -c:a copy` — no decode/encode, near-instant.
    // `-ss` before `-i` seeks to the nearest keyframe, so copied video and audio start
    // at slightly different points and the clip plays out of sync; make_zero re-bases
    // both streams to the same origin.
    args.push(...audio.video, ...audio.audio, '-c:v', 'copy', ...audioOutArgs(audio, '160k'),
      '-avoid_negative_ts', 'make_zero', outputPath);
    return args;
  }

  args.push(filter.flag, filter.value);
  // A -filter_complex graph's unlabelled output is mapped on its own, so only the audio
  // is named there; a plain -vf applies to whichever video stream is mapped.
  args.push(...(filter.flag === '-filter_complex' ? audio.audio : [...audio.video, ...audio.audio]));

  if (encoder === 'libx264') {
    // Software fallback for devices/streams the hardware encoder rejects; 'ultrafast'
    // keeps CPU export times as low as software can manage.
    // Small clips have a quarter of the pixels, which pays for a preset that holds up at
    // their bitrate.
    args.push('-c:v', 'libx264', ...(small
      ? ['-preset', 'veryfast', '-b:v', String(params.bitrate), '-maxrate', String(params.bitrate * 2), '-bufsize', String(params.bitrate * 4)]
      : ['-preset', 'ultrafast', '-crf', '23']), '-pix_fmt', 'yuv420p');
  } else {
    // Hardware H.264 encoder (Android MediaCodec) — far faster and cooler than software
    // libx264 on-device. It ignores -crf/-preset and takes a target bitrate instead.
    // NV12 first: many phone encoders refuse planar yuv420p, which silently dropped every
    // export to software. `-g` because ffmpeg's default of 12 frames means a keyframe
    // several times a second.
    args.push('-c:v', 'h264_mediacodec', '-b:v', String(params.bitrate), '-g', '60',
      '-pix_fmt', encoder === 'mediacodec' ? 'nv12' : 'yuv420p');
  }

  if (change && !audio.none) args.push('-af', change.audio);
  args.push(...audioOutArgs(audio, small ? String(SMALL_AUDIO_BITRATE) : undefined), outputPath);

  return args;
}

/** Runs `executeWithArgumentsAsync` and resolves once the session actually finishes (not just once it's queued). */
function runFfmpeg(args: string[], onStatistics?: (statistics: Statistics) => void): Promise<FFmpegSession> {
  return new Promise<FFmpegSession>((resolve, reject) => {
    FFmpegKit.executeWithArgumentsAsync(
      args,
      (completedSession) => resolve(completedSession),
      undefined,
      onStatistics
    ).catch(reject);
  });
}

/**
 * One-pass split for the copy case (Original aspect, no overlay).
 *
 * The segment muxer reads the source ONCE and writes every clip, instead of launching
 * ffmpeg per clip and re-seeking each time. On a long video that is the difference
 * between one sequential read and a hundred, which dominates everything else on a
 * phone's storage. Cuts land on keyframes — exactly what a per-clip stream copy did.
 */
function buildSegmentArgs(params: {
  inputPath: string;
  outputPattern: string;
  segments: Segment[];
  audio: AudioMap;
  /** True when the source track is already AAC stereo and can be copied as it is. */
  copyAudio: boolean;
}): string[] {
  const uniform = uniformClipLength(params.segments);
  const boundaries =
    uniform === null
      ? ['-segment_times', params.segments.slice(1).map((s) => s.startSec.toFixed(3)).join(',')]
      : ['-segment_time', String(uniform)];

  return [
    '-y',
    '-i',
    params.inputPath,
    // Video copied untouched; exactly one audio track, AAC stereo. Re-encoding audio that
    // already is that was nearly all the time this pass took.
    ...params.audio.video,
    ...params.audio.audio,
    '-c:v',
    'copy',
    ...(params.copyAudio ? ['-c:a', 'copy'] : audioOutArgs(params.audio, '160k')),
    '-f',
    'segment',
    ...(params.segments.length > 1 ? boundaries : []),
    '-segment_start_number',
    '1',
    '-reset_timestamps',
    '1',
    // Keeps each clip's audio aligned with its video: a stream copy cuts video on
    // keyframes but audio on its own packet boundaries.
    '-avoid_negative_ts',
    'make_zero',
    params.outputPattern,
  ];
}

export type ExportProgress = {
  clipIndex: number;
  clipCount: number;
  /** 0..1 progress within the clip currently being encoded. */
  clipFraction: number;
  /** 0..1 progress across the whole export. */
  overallFraction: number;
};

export type ClipExportResult = {
  segment: Segment;
  file: File;
};

/**
 * Cuts + formats every segment from `sourceUri`, writing each finished clip into
 * `clipsDirectory`. Stops on the first failure: the failed clip's partial output
 * is deleted, but clips that already finished successfully are left in place.
 */
export async function exportSegments(params: {
  sourceUri: string;
  segments: Segment[];
  /** 0.5 to 2; the segments are in seconds after it. */
  speed?: number;
  keepPitch?: boolean;
  aspect: Aspect;
  size?: OutputSize;
  background: Background;
  /** Audio track index (a:N), 'none', or null for the file's default. */
  audioTrack?: number | 'none' | null;
  /** Base name for the written clips: `<title>_part1.mp4`, `<title>_part2.mp4`, … */
  title: string;
  /**
   * Text burned into the start of each clip. A list, because a title, a subtitle and a
   * part number are three things rather than one line.
   *
   * Accepts a single object too: that is what the previous version of this screen sent,
   * and a draft saved by it must still export.
   */
  overlay?: OverlayInput | OverlayInput[];
  onProgress?: (progress: ExportProgress) => void;
  /** Checked between clips; returning true stops the export and keeps finished clips. */
  shouldCancel?: () => boolean;
}): Promise<ClipExportResult[]> {
  const { sourceUri, segments, background, title, overlay, onProgress, shouldCancel, size = 'full' } = params;
  let aspect = params.aspect;
  const wanted = Number(params.speed ?? 1);
  const speed = Number.isFinite(wanted) ? Math.min(2, Math.max(0.5, wanted)) : 1;
  const baseName = sanitizeTitle(title);
  // Resolved once per export against the file's own track list: an index past the end
  // (a stale choice) falls back to the default flag, as the server does.
  const audioTracks = await probeAudioTracks(toFsPath(sourceUri));
  const audioIndex = resolveAudioIndex(audioTracks, params.audioTrack ?? null);
  const chosenAudio = audioIndex === null ? undefined : audioTracks[audioIndex];
  const copyAudio = chosenAudio?.codec === 'AAC' && chosenAudio.channels === 2;

  if (!clipsDirectory.exists) {
    clipsDirectory.create({ intermediates: true });
  }

  const runId = Date.now();
  const results: ClipExportResult[] = [];

  // No faststart remux first: ffmpeg finds a trailing moov atom with one seek, so the
  // remux was a full extra read and write of the source for nothing.
  ensureTempDirectory();
  const inputPath = toFsPath(sourceUri);
  const audio = audioMapFor(audioIndex);

  // Sized against the output frame so a block looks proportionally the same at any
  // aspect. 'original' keeps the source dimensions, so those get probed — once, not
  // once per clip, and only when there is text to size (nothing else re-encodes).
  const overlayTextFiles: File[] = [];
  const hasOverlayInput = Array.isArray(overlay) ? overlay.length > 0 : Boolean(overlay);
  let dims = targetDims(aspect, size);
  const source = dims || hasOverlayInput || speed !== 1 ? await probeVideo(inputPath) : null;
  const change = speedChange(speed, params.keepPitch ?? true, source?.fps ?? 30);
  const framing = await detectFraming({
    frame: source,
    target: dims,
    durationSec: source?.durationSec ?? 0,
    inputPath,
    runLog: async (args) => (await runFfmpeg(args)).getAllLogsAsString(),
  });
  // Right shape, no text, and a codec every app accepts: cut it as it is, which is
  // near-instant and loses no quality.
  if (!change && framing.fills && !framing.crop && !hasOverlayInput && source?.codec === 'h264' && !tooBigToCopy(source, dims, size)) {
    aspect = 'original';
    dims = null;
  }
  const small = size === 'small' && dims !== null;
  const sourceSize = dims ? null : source;
  const bitrate = small ? SMALL_VIDEO_BITRATE : dims ? bitrateForTarget(source) : bitrateForSize(sourceSize);
  const encodes = dims !== null || hasOverlayInput || change !== null;
  ensureSpaceFor(sourceUri, segments, source?.durationSec ?? 0, encodes ? bitrate + 128_000 : null);
  // Text is laid out at full size, which is what the preview shows, and scaled with the clip.
  const textScale = small ? SMALL_SCALE : 1;
  const targetHeight = (dims ? dims.height / textScale : sourceSize?.height) ?? 1080;
  const targetWidth = dims ? dims.width / textScale : Math.round((targetHeight * 9) / 16);

  // Sanitised through the shared model, so the phone and the server agree on what was
  // asked for. Doing it once rather than per clip also means two clips cannot disagree.
  const blocks: OverlayConfig[] = [];
  const rawBlocks = overlayModel.sanitizeOverlays(overlay ?? null, {
    frameWidth: targetWidth,
    defaultSize: Math.max(18, Math.round(targetHeight / 18)),
  });

  // Fonts resolved up front: unpacking a bundled face touches the filesystem, and doing
  // that inside the per-clip loop would repeat it for every clip.
  const fontPaths = new Map<string, string>();
  for (const block of rawBlocks) {
    if (fontPaths.has(block.font)) continue;
    const bundled = await bundledFontPath(block.font);
    const system = bundled
      ? null
      : sharedFonts.resolveFont(block.font, 'android', (candidate: string) => {
          try {
            return new File(`file://${candidate}`).exists;
          } catch {
            return false;
          }
        });
    // Empty string means "no fontfile= argument", which leaves ffmpeg its own default
    // rather than failing the clip over a missing typeface.
    fontPaths.set(block.font, bundled ?? system ?? resolveFontFile() ?? '');
  }

  // Fast path: nothing to re-encode, so a single ffmpeg run produces every clip.
  // Skipped when random lengths would make the boundary list unreasonably large.
  const boundaryChars = uniformClipLength(segments) === null ? boundaryCharCount(segments) : 0;
  if (!change && rawBlocks.length === 0 && !dims && boundaryChars <= MAX_BOUNDARY_CHARS) {
    const pattern = toFsPath(new File(clipsDirectory, `${baseName}_part%d.mp4`).uri);
    const totalSec = segments.length > 0 ? segments[segments.length - 1].endSec : 0;
    const onStats = (statistics: Statistics) => {
      const t = statistics.getTime() / 1000;
      if (!onProgress || !Number.isFinite(t) || t <= 0 || !(totalSec > 0)) return;
      const found = segments.findIndex((s) => t < s.endSec);
      const i = found < 0 ? segments.length - 1 : found;
      const length = segments[i].endSec - segments[i].startSec;
      const clipFraction = length > 0 ? Math.min(1, Math.max(0, (t - segments[i].startSec) / length)) : 0;
      onProgress({ clipIndex: i, clipCount: segments.length, clipFraction, overallFraction: Math.min(1, t / totalSec) });
    };
    const onePass = (copy: boolean) =>
      runFfmpeg(buildSegmentArgs({ inputPath, outputPattern: pattern, segments, audio, copyAudio: copy }), onStats);

    let session = await onePass(copyAudio);
    let returnCode = await session.getReturnCode();
    // Some containers carry AAC that cannot be copied into MP4; encoding it still can.
    if (copyAudio && !ReturnCode.isSuccess(returnCode)) {
      session = await onePass(false);
      returnCode = await session.getReturnCode();
    }

    if (ReturnCode.isSuccess(returnCode)) {
      for (const segment of segments) {
        const file = new File(clipsDirectory, `${baseName}_part${segment.index + 1}.mp4`);
        if (file.exists) results.push({ segment, file });
      }
      onProgress?.({
        clipIndex: results.length - 1,
        clipCount: segments.length,
        clipFraction: 1,
        overallFraction: 1,
      });
      cleanupTempFiles(overlayTextFiles);
      return results;
    }
    // Segment muxing can reject unusual containers; fall through to per-clip cutting.
  }

  // Settled on the first clip that encodes, then reused. Whether MediaCodec will take this
  // stream is a property of the device and the source, not of the clip — so a phone that
  // rejects it is not asked again for every one of sixty clips.
  let encoderChoice: VideoEncoder | null = null;
  // One lane until the hardware encoder has worked once. Software never gets a second:
  // libx264 already uses every core from inside one process.
  const tuner = createLaneTuner({
    start: START_LANES,
    max: source && source.width * source.height > FULL_HD_PIXELS ? MAX_LANES_ABOVE_HD : MAX_LANES,
    freeBytes: availableMemory,
    clipBytes: laneBytes(source, dims),
    reserveBytes: MEMORY_RESERVE,
  });
  const lanes = () => (encoderChoice === null || encoderChoice === 'libx264' ? 1 : tuner.lanes);
  /** Lets the scheduler start another clip without waiting for one to finish. */
  let wake: () => void = () => {};
  let doneSec = 0;

  const count = segments.length;
  const fractions = new Map<number, number>();
  let done = 0;
  let reported = 0;

  // With two clips in flight there is no single "current" one, so clipIndex counts the
  // clips completed, and the overall figure never goes backwards.
  const report = () => {
    if (!onProgress) return;
    let partial = 0;
    for (const fraction of fractions.values()) partial += fraction;
    reported = Math.max(reported, Math.min(1, (done + partial) / count));
    const current: number | undefined = fractions.values().next().value;
    onProgress({
      clipIndex: Math.min(done, count - 1),
      clipCount: count,
      clipFraction: current ?? 1,
      overallFraction: reported,
    });
  };

  const pending = segments.map((_, i) => i);
  const active = new Set<Promise<void>>();
  let failure: { error: unknown } | null = null;
  // Clips that have had another ffmpeg running beside them. Remembered rather than read
  // at failure time: two lanes can fail together, and the second would find itself alone.
  const overlapped = new Set<number>();

  /** Encodes one clip. Returns false when it should be retried with nothing else running. */
  const encodeClip = async (i: number): Promise<boolean> => {
    const segment = segments[i];
    const durSec = segment.endSec - segment.startSec;
    const file = new File(clipsDirectory, `${baseName}_part${segment.index + 1}.mp4`);
    // A previous export with the same title would otherwise leave a stale file behind
    // that ffmpeg's `-y` overwrites but MediaLibrary may already have indexed.
    deleteQuietly(file);

    try {
      const outputPath = toFsPath(file.uri);
      const onStats = (statistics: Statistics) => {
        const fraction = statistics.getTime() / (durSec * 1000);
        if (!(durSec > 0) || !Number.isFinite(fraction) || fraction <= 0) return;
        if (!fractions.has(i)) return;
        fractions.set(i, Math.min(1, fraction));
        report();
        let videoSec = doneSec;
        for (const [n, f] of fractions) videoSec += f * (segments[n].endSec - segments[n].startSec);
        const before = tuner.lanes;
        if (lanes() > 1 && tuner.update(videoSec, active.size, Date.now()) > before) wake();
      };

      // One text file per block per clip, so drawtext reads the words via `textfile=`
      // and user-supplied punctuation never reaches the filtergraph. A block that draws
      // nothing on this clip — a first-part-only one, past part 1 — is simply absent.
      const partNumber = segment.index + 1;
      const overlayConfigs: OverlayConfig[] = [];
      for (let b = 0; b < rawBlocks.length; b++) {
        const block = rawBlocks[b];
        const line = overlayModel.textForClip(block, partNumber);
        if (!line) continue;

        const textFile = new File(tempDirectory, `overlay-${runId}-${partNumber}-${b}.txt`);
        textFile.write(line);
        overlayTextFiles.push(textFile);
        overlayConfigs.push({
          textFilePath: toFsPath(textFile.uri),
          position: block.position,
          startSec: block.startSec,
          seconds: block.seconds,
          fontFile: fontPaths.get(block.font) ?? '',
          fontSize: Math.round(block.fontSize * textScale),
          boxPadding: Math.round(16 * textScale),
          x: block.x,
          y: block.y,
          color: block.color,
          strokeColor: block.strokeColor,
          strokeWidth: block.strokeWidth > 0 ? Math.max(1, Math.round(block.strokeWidth * textScale)) : 0,
          boxColor: block.boxColor,
          boxOpacity: block.boxOpacity,
          align: block.align,
          opacity: block.opacity,
        });
      }

      const encodes = change !== null || buildFilter(aspect, size, background, framing, overlayConfigs) !== null;
      const run = async (encoder: VideoEncoder) => {
        const session = await runFfmpeg(
          buildFfmpegArgs({
            inputPath,
            outputPath,
            startSec: segment.startSec,
            durSec,
            aspect,
            size,
            background,
            framing,
            encoder,
            overlays: overlayConfigs,
            audio,
            bitrate,
            change,
          }),
          onStats
        );
        return { session, returnCode: await session.getReturnCode() };
      };

      // Starts at the remembered encoder and works down: hardware can also give out
      // part-way through a run, and that should cost speed rather than the export.
      let encoder: VideoEncoder = encoderChoice ?? ENCODERS[0];
      let result = await run(encoder);
      while (encodes && encoder !== 'libx264' && !ReturnCode.isSuccess(result.returnCode)) {
        // Failing beside another clip usually means the phone has no second encoder
        // session to give, which says nothing about whether hardware works.
        if (overlapped.has(i)) {
          deleteQuietly(file);
          return false;
        }
        encoder = ENCODERS[ENCODERS.indexOf(encoder) + 1];
        result = await run(encoder);
      }

      const { session, returnCode } = result;
      if (!ReturnCode.isSuccess(returnCode)) {
        const logs = await session.getAllLogsAsString();
        throw new Error(`FFmpeg failed on clip ${segment.index + 1} (code ${returnCode.getValue()}): ${logs.slice(-500)}`);
      }
      if (!file.exists) {
        throw new Error(`FFmpeg reported success but no output file was written for clip ${segment.index + 1}.`);
      }

      // Only remembered on success, and only for a clip that really was encoded.
      if (encodes) {
        encoderChoice = encoder;
      }
      results.push({ segment, file });
      return true;
    } catch (error) {
      deleteQuietly(file);
      throw error;
    }
  };

  const start = (i: number) => {
    fractions.set(i, 0);
    overlapped.delete(i);
    if (fractions.size > 1) for (const index of fractions.keys()) overlapped.add(index);
    const task: Promise<void> = encodeClip(i)
      .then((finished) => {
        fractions.delete(i);
        if (finished) {
          done += 1;
          doneSec += segments[i].endSec - segments[i].startSec;
          report();
        } else {
          tuner.refuse();
          pending.unshift(i);
        }
      })
      .catch((error: unknown) => {
        fractions.delete(i);
        failure ??= { error };
      })
      .finally(() => {
        active.delete(task);
      });
    active.add(task);
  };

  for (;;) {
    while (!failure && pending.length > 0 && active.size < lanes() && !shouldCancel?.()) {
      start(pending.shift() as number);
    }
    // Nothing running and nothing more to start. A failure waits for the other lane
    // first, so no ffmpeg is left reading files that are about to be removed.
    if (active.size === 0) break;
    await Promise.race([...active, new Promise<void>((resolve) => (wake = resolve))]);
  }

  cleanupTempFiles(overlayTextFiles);
  const failed = failure as { error: unknown } | null;
  if (failed) throw failed.error;

  return results.sort((a, b) => a.segment.index - b.segment.index);
}

function deleteQuietly(file: File): void {
  try {
    if (file.exists) file.delete();
  } catch {
    // Best-effort: ffmpeg overwrites with -y, and the caller's error is what matters.
  }
}

/** Bytes of the source, or 0 when it cannot be read — a content:// URI often cannot. */
function sourceSizeOf(sourceUri: string): number {
  try {
    const file = new File(sourceUri);
    return file.exists && typeof file.size === 'number' ? file.size : 0;
  } catch {
    return 0;
  }
}

function formatGb(bytes: number): string {
  const gb = bytes / 1024 ** 3;
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`;
}

function cleanupTempFiles(overlayTextFiles: File[]): void {
  // Leftover temp files don't affect the exported clips.
  for (const temp of overlayTextFiles) deleteQuietly(temp);
}
