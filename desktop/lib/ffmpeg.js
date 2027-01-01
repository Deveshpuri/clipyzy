/**
 * FFmpeg binary resolution, probing and argument building for the desktop app.
 *
 * The filter recipes produce the same look as the Android app's
 * `src/services/videoProcessor.ts`, but are cheaper to run: a smaller blur canvas,
 * crop-before-scale, and no background at all when the source already has the target
 * shape.
 */
'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { uniformClipLength, boundaryCharCount, MAX_BOUNDARY_CHARS } = require('../../shared/segments');
const framingModel = require('../../shared/framing');
const { SMALL_SCALE, SMALL_VIDEO_BITRATE, SMALL_AUDIO_BITRATE, targetDims, tooBigToCopy } = require('../../shared/outputSize');

const HARDWARE_ENCODERS = ['h264_nvenc', 'h264_qsv', 'h264_amf'];

/**
 * Locates a usable ffmpeg/ffprobe.
 *
 * When packaged with `pkg`, the bundled binaries live in the virtual snapshot
 * filesystem, which `spawn` cannot execute. They are copied out to a temp directory
 * once per machine and run from there.
 */
function resolveBinary(name) {
  const exe = process.platform === 'win32' ? `${name}.exe` : name;

  if (process.pkg) {
    const sibling = path.join(path.dirname(process.execPath), 'bin', exe);
    if (fs.existsSync(sibling)) return sibling;

    const snapshot = path.join(__dirname, '..', 'bin', exe);
    const extracted = path.join(os.tmpdir(), 'split-video-bin', exe);
    if (!fs.existsSync(extracted) && fs.existsSync(snapshot)) {
      fs.mkdirSync(path.dirname(extracted), { recursive: true });
      // Write-then-rename, so closing the app mid-copy can't leave a broken binary.
      const partial = `${extracted}.${process.pid}.part`;
      fs.writeFileSync(partial, fs.readFileSync(snapshot));
      if (process.platform !== 'win32') fs.chmodSync(partial, 0o755);
      fs.renameSync(partial, extracted);
    }
    if (fs.existsSync(extracted)) return extracted;
  }

  // Development, or a build shipped with a sibling bin/ folder.
  const local = path.join(__dirname, '..', 'bin', exe);
  if (fs.existsSync(local)) return local;

  const common =
    process.platform === 'win32'
      ? [`C:\\ffmpeg\\bin\\${exe}`, `C:\\ffmpeg\\${exe}`]
      : ['/usr/bin/' + exe, '/usr/local/bin/' + exe];
  for (const candidate of common) {
    if (fs.existsSync(candidate)) return candidate;
  }

  // Fall back to PATH.
  return exe;
}

const FFMPEG = resolveBinary('ffmpeg');
const FFPROBE = resolveBinary('ffprobe');

/** Captures stdout, used for probes. */
function capture(binary, args) {
  return new Promise((resolve) => {
    const child = spawn(binary, args, { windowsHide: true });
    let out = '';
    child.stdout.on('data', (chunk) => (out += chunk.toString()));
    child.on('error', () => resolve(''));
    child.on('close', () => resolve(out));
  });
}

/**
 * Runs ffmpeg. `onLine` receives stdout line by line (`-progress pipe:1` output);
 * `onSpawn` hands back the child so a running export can be stopped.
 */
function run(binary, args, { onLine, onSpawn } = {}) {
  return new Promise((resolve) => {
    const child = spawn(binary, args, { windowsHide: true });
    let stderr = '';
    let buffered = '';

    child.stdout.on('data', (chunk) => {
      if (!onLine) return;
      buffered += chunk.toString();
      const lines = buffered.split(/\r?\n/);
      buffered = lines.pop();
      lines.forEach(onLine);
    });
    child.stderr.on('data', (chunk) => {
      // Keep only the tail: the error is always last.
      stderr = (stderr + chunk.toString()).slice(-4000);
    });

    child.on('error', (error) => resolve({ code: -1, stderr: String(error) }));
    child.on('close', (code) => resolve({ code, stderr }));
    if (onSpawn) onSpawn(child);
  });
}

/** One small JPEG from `file`, or an empty buffer. */
function grabFrame(file, atSec) {
  return new Promise((resolve) => {
    const child = spawn(FFMPEG, [
      '-v', 'error', '-nostdin', '-threads', '1', '-ss', Math.max(0, atSec).toFixed(2), '-i', file,
      '-map', '0:v:0', '-frames:v', '1', '-vf', 'scale=-2:168:flags=fast_bilinear', '-q:v', '6',
      '-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1',
    ], { windowsHide: true });
    const chunks = [];
    const timer = setTimeout(() => child.kill(), 10_000);
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.resume();
    child.on('error', () => { clearTimeout(timer); resolve(Buffer.alloc(0)); });
    child.on('close', () => { clearTimeout(timer); resolve(Buffer.concat(chunks)); });
  });
}

/** Seconds of output written so far, from a `-progress` line, else `null`. */
function progressSeconds(line) {
  const match = /^out_time_us=(\d+)/.exec(line);
  return match ? Number(match[1]) / 1e6 : null;
}

/** Seconds of picture and of sound really in a finished clip; empty if unknown. */
async function writtenSeconds(file) {
  const out = await capture(FFPROBE, ['-v', 'error', '-show_entries', 'stream=duration', '-of', 'csv=p=0', file]);
  return out.split(/\s+/).map(parseFloat).filter(Number.isFinite);
}

/** "30000/1001" to a number, or 30 when the file doesn't say anything usable. */
function frameRate(text) {
  const [n, d] = String(text || '').split('/').map(Number);
  const fps = n / (d || 1);
  return fps >= 1 && fps <= 240 ? fps : 30;
}

/** Duration and video dimensions (as displayed, i.e. after rotation). */
async function probe(filePath) {
  const out = await capture(FFPROBE, [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'format=duration:stream=codec_name,width,height,avg_frame_rate:stream_side_data=rotation',
    '-of', 'json', filePath,
  ]);
  try {
    const data = JSON.parse(out);
    const stream = (data.streams && data.streams[0]) || {};
    const duration = Number(data.format && data.format.duration);
    const rotation = Number(((stream.side_data_list || []).find((s) => s.rotation) || {}).rotation) || 0;
    const turned = Math.abs(rotation) % 180 === 90;
    return {
      durationSec: Number.isFinite(duration) && duration > 0 ? duration : 0,
      width: (turned ? stream.height : stream.width) || 0,
      height: (turned ? stream.width : stream.height) || 0,
      codec: stream.codec_name || '',
      fps: frameRate(stream.avg_frame_rate),
    };
  } catch {
    return { durationSec: 0, width: 0, height: 0 };
  }
}

/** Encoder-specific quality flags. */
function encoderArgs(encoder) {
  switch (encoder) {
    case 'h264_nvenc':
      return ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', '23', '-b:v', '0'];
    case 'h264_qsv':
      return ['-c:v', 'h264_qsv', '-preset', 'veryfast', '-global_quality', '23'];
    case 'h264_amf':
      return ['-c:v', 'h264_amf', '-quality', 'balanced', '-rc', 'cqp', '-qp_i', '23', '-qp_p', '23'];
    default:
      return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21'];
  }
}

/** Small clips aim at a bitrate instead of a quality, so their size can be promised. */
function smallEncoderArgs(encoder) {
  const rate = ['-b:v', String(SMALL_VIDEO_BITRATE), '-maxrate', String(SMALL_VIDEO_BITRATE * 2), '-bufsize', String(SMALL_VIDEO_BITRATE * 4)];
  switch (encoder) {
    case 'h264_nvenc':
      return ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', ...rate];
    case 'h264_qsv':
      return ['-c:v', 'h264_qsv', '-preset', 'veryfast', ...rate];
    case 'h264_amf':
      return ['-c:v', 'h264_amf', '-quality', 'balanced', '-rc', 'vbr_peak', ...rate];
    default:
      return ['-c:v', 'libx264', '-preset', 'veryfast', ...rate];
  }
}

/**
 * Picks the fastest *working* H.264 encoder.
 *
 * `-encoders` reports what the ffmpeg build was compiled with, not what the machine can
 * run, so each hardware candidate is trial-encoded before it is trusted. The trial is
 * 256x256 because NVENC rejects very small frames. Probed once per launch.
 */
let encoderPromise = null;
function detectEncoder() {
  if (!encoderPromise) {
    encoderPromise = (async () => {
      const listing = await capture(FFMPEG, ['-hide_banner', '-encoders']);
      for (const candidate of HARDWARE_ENCODERS) {
        if (!listing.includes(candidate)) continue;
        const trial = await run(FFMPEG, [
          '-hide_banner', '-v', 'error', '-nostdin',
          '-f', 'lavfi', '-i', 'color=black:s=256x256:d=0.2',
          ...encoderArgs(candidate),
          '-pix_fmt', 'yuv420p', '-frames:v', '2', '-f', 'null', '-',
        ]);
        if (trial.code === 0) return candidate;
      }
      return 'libx264';
    })();
  }
  return encoderPromise;
}

/**
 * How many clips to encode at once to begin with; the lane tuner takes it from there, up
 * to `max`. One ffmpeg already uses several cores for decoding
 * and filtering, so more than a few lanes only adds contention; hardware encoders also
 * cap the number of concurrent sessions.
 */
function concurrencyFor(encoder, cores = os.cpus().length || 2) {
  if (encoder === 'libx264') return { start: Math.max(1, Math.min(3, Math.floor(cores / 6))), max: Math.max(1, Math.min(4, Math.floor(cores / 4))) };
  return { start: Math.max(1, Math.min(3, Math.floor(cores / 3))), max: Math.max(1, Math.min(6, Math.floor(cores / 2))) };
}

/** Hardware decoder worth trying beside an encoder. ffmpeg falls back by itself if it can't. */
function hardwareDecoder(encoder) {
  if (encoder === 'h264_nvenc') return 'cuda';
  return { win32: 'd3d11va', darwin: 'videotoolbox', linux: 'vaapi' }[process.platform] || null;
}

/** How much faster hardware decoding must be before it is trusted over the processor. */
const DECODER_GAIN = 1.1;
const TRIAL_SECONDS = 6;

/**
 * Times the real work both ways on a few seconds of this video. Hardware decoding is not
 * always faster: on a laptop where one chip decodes and encodes, it took a third longer.
 * `runTrial(decoder, startSec, durSec, n)` resolves to true when ffmpeg succeeded.
 */
async function pickDecoder({ encoder, durationSec, lanes, runTrial }) {
  const candidate = hardwareDecoder(encoder);
  if (!candidate) return null;
  const time = async (decoder) => {
    const began = Date.now();
    const ok = await Promise.all(Array.from({ length: lanes }, (_, n) =>
      runTrial(decoder, (durationSec * (n + 1)) / (lanes + 1), TRIAL_SECONDS, n)));
    return ok.every(Boolean) ? Date.now() - began : Infinity;
  };
  // Unmeasured first run: whichever goes first would also pay for reading the file cold.
  await runTrial(null, durationSec / (lanes + 1), 1, 0);
  const processor = await time(null);
  const hardware = await time(candidate);
  return hardware * DECODER_GAIN < processor ? candidate : null;
}

/** Whether the picture already has the target's shape, black bars aside. */
function detectFraming(source, aspect, size, inputPath) {
  return framingModel.detectFraming({
    frame: source,
    target: targetDims(aspect, size),
    durationSec: source.durationSec,
    inputPath,
    runLog: async (args) => (await run(FFMPEG, args)).stderr,
  });
}

/** Scale/pad/crop/blur filter for an aspect + background pair. */
function buildFormatFilter(aspect, size, background, framing) {
  const dims = targetDims(aspect, size);
  if (!dims) return null;

  const { width: W, height: H } = dims;
  if (framing && framing.fills) return framingModel.fillFilter(framing, dims);

  const fit = `scale=${W}:${H}:force_original_aspect_ratio=decrease:force_divisible_by=2`;
  if (background === 'black') {
    return `${fit},pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`;
  }
  if (background === 'crop') {
    // Crop first, then scale: scaling first would resize pixels only to throw them away.
    return `crop='min(iw,ih*${W}/${H})':'min(ih,iw*${H}/${W})',scale=${W}:${H},setsar=1`;
  }
  // Blur an eighth-size copy and upscale: the blur destroys detail anyway.
  const bw = Math.round(W / 16) * 2;
  const bh = Math.round(H / 16) * 2;
  return (
    `split=2[bg][fg];` +
    `[bg]scale=${bw}:${bh}:force_original_aspect_ratio=increase:flags=fast_bilinear,` +
    `crop=${bw}:${bh},boxblur=${size === 'small' ? 2 : 4},scale=${W}:${H}:flags=fast_bilinear,setsar=1[b];` +
    `[fg]${fit}[f];` +
    `[b][f]overlay=(W-w)/2:(H-h)/2`
  );
}

/** Escapes a path for use inside a quoted filtergraph option. */
function filterPath(value) {
  return value.replace(/\\/g, '/').replace(/'/g, "'\\\\\\''").replace(/:/g, '\\:');
}

/** A named font file avoids depending on fontconfig being set up on the machine. */
const FONT_FILE = [
  path.join(process.env.SystemRoot || 'C:\\Windows', 'Fonts', 'arial.ttf'),
  '/System/Library/Fonts/Supplemental/Arial.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
].find((candidate) => fs.existsSync(candidate));

/**
 * Sizes and places the texts of one clip. Long lines shrink to fit the width (0.56 em is
 * Arial's average character), and texts sharing a position stack instead of overlapping.
 */
function textLayout(texts, frame, size) {
  const scale = size === 'small' ? SMALL_SCALE : 1;
  const stacked = {};
  return texts.map((t) => {
    const normal = Math.max(18, Math.round(frame.height / 18));
    const fontSize = Math.max(12, Math.min(normal, Math.floor((frame.width * 0.88) / (t.line.length * 0.56))));
    const shift = stacked[t.position] || 0;
    stacked[t.position] = shift + Math.round(fontSize * 1.2 + 44 * scale);
    return { ...t, fontSize, shift, scale };
  });
}

/** `drawtext` clause burning one text into the clip; 0 seconds means the whole clip. */
function buildDrawText(overlay) {
  const shift = overlay.shift || 0;
  const scale = overlay.scale || 1;
  const y =
    overlay.position === 'top' ? `h*0.07+${shift}`
      : overlay.position === 'center' ? `(h-text_h)/2+${shift}` : `h*0.90-text_h-${shift}`;

  return [
    `drawtext=textfile='${filterPath(overlay.textFilePath)}'`,
    ...(FONT_FILE ? [`fontfile='${filterPath(FONT_FILE)}'`] : []),
    // The text is literal; without this a `%` is read as a template.
    'expansion=none',
    `fontsize=${overlay.fontSize}`,
    'fontcolor=white',
    `borderw=${Math.round(3 * scale)}`,
    'bordercolor=black@0.85',
    'box=1',
    'boxcolor=black@0.45',
    `boxborderw=${16 * scale}`,
    'x=(w-text_w)/2',
    `y=${y}`,
    ...(overlay.seconds > 0 ? [`enable='lt(t,${overlay.seconds})'`] : []),
  ].join(':');
}

/**
 * Video and audio filters that play a clip `speed` times as fast. They come before every
 * other filter: spare frames are dropped before any work is spent on them, and text
 * timings count in finished-clip seconds.
 *
 * `keepPitch` stretches the sound so voices stay natural. Without it the sound is replayed
 * at another rate, like a tape: higher when faster, deeper when slower.
 */
function speedFilters(speed, keepPitch, fps) {
  if (speed === 1) return null;
  const rate = 48000;
  return {
    video: `setpts=PTS/${speed},fps=${fps}`,
    audio: keepPitch ? `atempo=${speed}` : `aresample=${rate},asetrate=${Math.round(rate * speed)},aresample=${rate}`,
  };
}

/**
 * Builds argv for one clip. With no filter needed (Original aspect, no overlay) this is
 * a stream copy: no decode, no encode.
 *
 * `startSec` and `durSec` are in finished-video time, so at 2x they cover twice as much source.
 */
function buildClipArgs({ inputPath, outputPath, startSec, durSec, aspect, size, background, overlays = [], encoder, decoder, framing, reencode, speed = 1, keepPitch = true, fps = 30 }) {
  const base = buildFormatFilter(aspect, size, background, framing);
  const small = size === 'small' && Boolean(base);
  // `-nostdin` stops ffmpeg grabbing the console when several run at once.
  const args = ['-hide_banner', '-v', 'error', '-nostdin', '-nostats', '-progress', 'pipe:1', '-y',
    ...(decoder ? ['-hwaccel', decoder] : []),
    '-ss', (startSec * speed).toFixed(3), '-i', inputPath, '-t', durSec.toFixed(3)];

  let filter = base;
  if (overlays.length > 0) {
    const drawText = overlays.map(buildDrawText).join(',');
    // 4:2:0 output needs even dimensions; an untouched source may not have them.
    filter = base ? `${base},${drawText}` : `pad=ceil(iw/2)*2:ceil(ih/2)*2,${drawText}`;
  }

  // `reencode` covers sources whose codecs can't be copied into MP4.
  if (!filter && reencode) filter = 'pad=ceil(iw/2)*2:ceil(ih/2)*2';

  const change = speedFilters(speed, keepPitch, fps);
  if (change) filter = `${change.video},${filter || 'pad=ceil(iw/2)*2:ceil(ih/2)*2'}`;

  if (!filter) {
    // `-ss` before `-i` seeks to the nearest keyframe, so copied video and audio start
    // at slightly different points; make_zero re-bases both to the same origin.
    args.push('-c:v', 'copy', '-c:a', 'copy', '-avoid_negative_ts', 'make_zero', outputPath);
    return args;
  }

  // The blur recipe declares labels, so it needs filter_complex rather than -vf.
  args.push(filter.includes('[') ? '-filter_complex' : '-vf', filter);
  args.push(...(small ? smallEncoderArgs(encoder) : encoderArgs(encoder)), '-pix_fmt', 'yuv420p');
  if (change) args.push('-af', change.audio);
  args.push('-c:a', 'aac', '-b:a', small ? String(SMALL_AUDIO_BITRATE) : '128k', '-movflags', '+faststart', outputPath);
  return args;
}

/**
 * One-pass split for the copy case (Original aspect, no overlay).
 *
 * The segment muxer reads the source ONCE and writes every clip. Cuts land on
 * keyframes. Each finished file name is listed on stdout, which drives live progress.
 */
function buildSegmentArgs({ inputPath, outputPattern, segments }) {
  const uniform = uniformClipLength(segments);
  const boundaries = uniform === null
    ? ['-segment_times', segments.slice(1).map((s) => s.startSec.toFixed(3)).join(',')]
    : ['-segment_time', String(uniform)];

  return [
    '-hide_banner', '-v', 'error', '-nostdin', '-nostats', '-progress', 'pipe:1', '-y',
    '-i', inputPath,
    // Video and audio only: subtitle and data tracks often cannot go into an MP4.
    '-map', '0:v:0', '-map', '0:a?',
    '-c', 'copy',
    '-f', 'segment',
    ...(segments.length > 1 ? boundaries : ['-segment_time', '86400']),
    '-segment_start_number', '1',
    '-segment_list', 'pipe:1',
    '-segment_list_type', 'flat',
    '-reset_timestamps', '1',
    // Keeps each clip's audio aligned with its video on the one-pass copy path.
    '-avoid_negative_ts', 'make_zero',
    outputPattern,
  ];
}

/** True when the export needs no pixel work AND the one-pass args stay within limits. */
function canStreamCopy(aspect, overlayEnabled, segments) {
  if (aspect !== 'original' || overlayEnabled) return false;
  if (!segments || segments.length < 2) return true;
  if (uniformClipLength(segments) !== null) return true;

  // Random lengths must list every boundary; very long sources can overflow the limit.
  return boundaryCharCount(segments) <= MAX_BOUNDARY_CHARS;
}

module.exports = {
  FFMPEG,
  FFPROBE,
  targetDims,
  tooBigToCopy,
  run,
  capture,
  probe,
  writtenSeconds,
  progressSeconds,
  grabFrame,
  detectFraming,
  textLayout,
  detectEncoder,
  concurrencyFor,
  pickDecoder,
  buildFormatFilter,
  buildClipArgs,
  buildSegmentArgs,
  canStreamCopy,
};
