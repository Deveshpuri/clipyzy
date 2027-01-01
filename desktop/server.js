/**
 * Split Video — desktop server.
 *
 * Serves a local web UI and does the cutting with a bundled ffmpeg. Deliberately
 * dependency-free: plain `http`, `fs` and `child_process` only, so the whole thing
 * packages into a single executable without native-module headaches. Free and
 * unlimited: there is no account, key or quota, and it works fully offline.
 *
 * Security: binds 127.0.0.1 exclusively, and refuses requests whose Host or Origin is
 * not this server, so another web page open in the browser cannot drive it.
 */
'use strict';

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const { computeFixedSegments, computeRandomSegments, sanitizeTitle } = require('./lib/segments');
const ffmpeg = require('./lib/ffmpeg');
const { FONTS, sanitizeOverlay, textForClip } = require('./lib/text');
const { version: VERSION } = require('./package.json');
const { createLaneTuner, laneBytes } = require('../shared/laneTuner');

const HOST = '127.0.0.1';
const DEFAULT_PORT = 4599;
const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.mkv', '.avi', '.webm', '.m4v']);

const ASPECTS = new Set(['9:16', '1:1', 'original']);
const BACKGROUNDS = new Set(['blur', 'black', 'crop']);
const MIME = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo' };
const MAX_CLIPS = 5000;
/** Memory left to everything else on the computer. */
const MEMORY_RESERVE = 1024 ** 3;
/** Shorter splits would be over before a decoder trial paid for itself. */
const MIN_TRIAL_VIDEO_SEC = 15 * 60;
/** The packaged app has no window to close, so it quits once no page is open. */
const IDLE_EXIT_MS = 3 * 60 * 1000;

/** Free bytes on the volume containing `target`, or null if it can't be determined. */
function freeSpace(target) {
  try {
    const stats = fs.statfsSync(path.parse(path.resolve(target)).root);
    return stats.bavail * stats.bsize;
  } catch {
    return null;
  }
}

function formatBytes(bytes) {
  return bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`;
}

/**
 * Working directories default to the roomiest drive, not the system drive.
 *
 * A long video needs its own size again for the clips (plus another copy if it was
 * uploaded rather than browsed). Defaulting to `C:` silently fails on machines whose
 * system drive is nearly full, which is the common case.
 */
function roomiestRoot() {
  const candidates = [path.parse(os.homedir()).root];
  if (process.platform === 'win32') {
    for (const letter of ['D:', 'E:', 'C:']) {
      const root = `${letter}\\`;
      if (fs.existsSync(root)) candidates.push(root);
    }
  }
  let best = candidates[0];
  let bestFree = freeSpace(best) || 0;
  for (const candidate of candidates.slice(1)) {
    const free = freeSpace(candidate) || 0;
    if (free > bestFree) { best = candidate; bestFree = free; }
  }
  return best;
}

const workRoot = process.env.SPLIT_VIDEO_WORK_ROOT || roomiestRoot();
const tempRoot = path.join(workRoot, 'SplitVideoTemp');
const defaultOutputRoot = path.join(workRoot, 'SplitVideo');

/** Suggests an output folder on the same drive as the source, avoiding a cross-drive copy. */
function suggestOutputRoot(sourcePath) {
  try {
    const root = path.parse(path.resolve(sourcePath)).root;
    if ((freeSpace(root) || 0) > 5 * 1024 ** 3) return path.join(root, 'SplitVideo');
  } catch {
    /* fall through */
  }
  return defaultOutputRoot;
}

/**
 * Videos the user explicitly chose this session, with their probed details. Only these
 * can be previewed or split, so no endpoint can be pointed at an arbitrary file.
 */
const sources = new Map();
/** Temporary copies made by uploads in this run, oldest first. */
const uploads = [];

/** @type {Map<string, object>} */
const jobs = new Map();
let queue = Promise.resolve();

/** Open pages, fed by server-sent events. */
const listeners = new Set();
let encoderName = null;
let lastSeen = Date.now();

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      raw += chunk;
      // A JSON control message is never large; refuse anything that looks wrong.
      if (raw.length > 1_000_000) reject(new Error('Body too large'));
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

/**
 * PowerShell 7 is preferred for dialogs: its FolderBrowserDialog runs on .NET Core,
 * where `AutoUpgradeEnabled` gives the modern Windows folder picker. Windows PowerShell
 * 5.1 is .NET Framework and only offers the old tree-view dialog. Detected once.
 */
let powershellExe = null;
function detectPowerShell() {
  powershellExe ||= new Promise((resolve) => {
    const probe = spawn('pwsh', ['-NoProfile', '-Command', 'exit 0'], { windowsHide: true, stdio: 'ignore' });
    probe.on('error', () => resolve('powershell'));
    probe.on('close', (code) => resolve(code === 0 ? 'pwsh' : 'powershell'));
  });
  return powershellExe;
}

/**
 * Starts a hidden picker helper that loads everything, then waits for one line on stdin:
 * 'video' or 'folder'. Starting PowerShell and compiling the window code takes seconds, so
 * one helper is always kept waiting and a click only has to show the dialog. It ends on its
 * own if this process goes away, because its stdin closes.
 *
 * `-EncodedCommand` takes base64 UTF-16LE, which sidesteps every layer of quoting
 * between Node, the shell and PowerShell — the source of a long tail of bugs when
 * scripts contain quotes, parentheses or `$`.
 */
async function startPicker() {
  const exe = await detectPowerShell();
  const encoded = Buffer.from(PICKER_SCRIPT, 'utf16le').toString('base64');
  // 5.1 needs -STA for dialogs; pwsh is already STA on Windows and rejects the flag.
  const args = ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded];
  const child = spawn(exe, exe === 'pwsh' ? args : ['-STA', ...args], { windowsHide: true });
  const picker = { child, ended: false };
  picker.result = new Promise((resolve) => {
    let out = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => (out += chunk));
    const end = (text) => { picker.ended = true; resolve(text); };
    child.on('error', () => end(''));
    child.on('close', () => end(out.replace(/^\uFEFF/, '').trim()));
  });
  child.stdin.on('error', () => {});
  child.stderr.resume();
  return picker;
}

let readyPicker = null;
function warmPicker() {
  if (process.platform === 'win32') readyPicker ||= startPicker();
}

/** Shows the native 'video' or 'folder' picker; null when cancelled or unavailable. */
async function pickWith(kind) {
  if (process.platform !== 'win32') return null;
  warmPicker();
  const taken = readyPicker;
  readyPicker = null;
  let picker = await taken;
  if (picker.ended) picker = await startPicker();
  picker.child.stdin.end(`${kind}\n`);
  const picked = await picker.result;
  warmPicker();
  return picked && fs.existsSync(picked) ? picked : null;
}

/**
 * The picker helper: a hidden owner window plus a timer that lifts the picker to the front.
 *
 * The helper runs in the background, so Windows ignores a plain request for the foreground
 * and the picker opened behind the app. Topmost needs no such permission, so the timer makes
 * the picker itself topmost, centred on the window the user clicked in. Joining that window's
 * input queue for a moment is what lets the picker take the keyboard as well.
 */
const PICKER_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$owner.FormBorderStyle = 'None'
$owner.StartPosition = 'Manual'
$owner.Size = New-Object System.Drawing.Size(1,1)
$owner.Location = New-Object System.Drawing.Point(-3000,-3000)

# Best-effort: Add-Type -MemberDefinition needs a C# compiler, which hardened or very old
# systems may lack. A failure here must not stop the dialog opening.
$ready = $false
try {
  Add-Type -Namespace Native -Name Win -MemberDefinition '
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int t, uint flags);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr pid);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool on);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  public static bool Lift(IntPtr owner, IntPtr app, int left, int top, int right, int bottom) {
    IntPtr d = GetWindow(owner, 6);
    if (d == IntPtr.Zero || d == owner || !IsWindowVisible(d)) return false;
    RECT r, a; GetWindowRect(d, out r);
    int w = r.R - r.L, h = r.B - r.T, x = r.L, y = r.T;
    if (app != IntPtr.Zero && GetWindowRect(app, out a)) {
      x = Math.Max(left, Math.Min(right - w, (a.L + a.R - w) / 2));
      y = Math.Max(top, Math.Min(bottom - h, (a.T + a.B - h) / 2));
    }
    SetWindowPos(d, new IntPtr(-1), x, y, 0, 0, 0x41);
    uint me = GetCurrentThreadId(), other = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero);
    bool joined = other != 0 && other != me && AttachThreadInput(me, other, true);
    SetForegroundWindow(d);
    if (joined) AttachThreadInput(me, other, false);
    return true;
  }
  '
  $ready = $true
} catch { }

$kind = [Console]::In.ReadLine()
if (-not $kind) { exit }

if ($ready) {
  $app = [Native.Win]::GetForegroundWindow()
  $area = [System.Windows.Forms.Screen]::FromHandle($app).WorkingArea
  $lift = New-Object System.Windows.Forms.Timer
  $lift.Interval = 50
  $lift.add_Tick({ if ([Native.Win]::Lift($owner.Handle, $app, $area.Left, $area.Top, $area.Right, $area.Bottom)) { $lift.Stop() } })
  $lift.Start()
}
$owner.Show()
$owner.Activate()

if ($kind -eq 'folder') {
  $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
  $dialog.Description = 'Choose where clips are saved'
  $dialog.ShowNewFolderButton = $true
  # .NET Core only: puts the text in the title bar of the modern picker.
  if ($dialog.PSObject.Properties.Name -contains 'UseDescriptionForTitle') { $dialog.UseDescriptionForTitle = $true }
  if ($dialog.PSObject.Properties.Name -contains 'AutoUpgradeEnabled') { $dialog.AutoUpgradeEnabled = $true }
  if ($dialog.ShowDialog($owner) -eq 'OK') { [Console]::Out.WriteLine($dialog.SelectedPath) }
} else {
  $dialog = New-Object System.Windows.Forms.OpenFileDialog
  $dialog.Title = 'Choose a video to split'
  $dialog.Filter = 'Video files|*.mp4;*.mov;*.mkv;*.avi;*.webm;*.m4v|All files|*.*'
  if ($dialog.ShowDialog($owner) -eq 'OK') { [Console]::Out.WriteLine($dialog.FileName) }
}
$owner.Close()
$owner.Dispose()
`;

function openInFileManager(target) {
  if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) return;
  const command = process.platform === 'win32' ? 'explorer' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  spawn(command, [target], { detached: true, stdio: 'ignore' }).on('error', () => {});
}

/** Browsers that can show a page as an app: its own window, no tabs or address bar. */
function appWindowBrowser() {
  const { ProgramFiles, LOCALAPPDATA } = process.env;
  const roots = [process.env['ProgramFiles(x86)'], ProgramFiles, LOCALAPPDATA].filter(Boolean);
  return ['Microsoft\\Edge\\Application\\msedge.exe', 'Google\\Chrome\\Application\\chrome.exe']
    .flatMap((exe) => roots.map((root) => path.join(root, exe)))
    .find((file) => fs.existsSync(file));
}

function openWindow(url) {
  const browser = process.platform === 'win32' ? appWindowBrowser() : null;
  if (!browser) return openInBrowser(url);
  const child = spawn(browser, [`--app=${url}`, '--window-size=1120,880', '--no-first-run'], { detached: true, stdio: 'ignore' });
  child.on('error', () => openInBrowser(url));
  return child.unref();
}

function openInBrowser(url) {
  if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '""', url], { detached: true, windowsHide: true });
  else if (process.platform === 'darwin') spawn('open', [url], { detached: true });
  else spawn('xdg-open', [url], { detached: true });
}

// ---------------------------------------------------------------------------
// job execution
// ---------------------------------------------------------------------------

function snapshot() {
  const list = Array.from(jobs.values())
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((job) => ({
      id: job.id,
      title: job.title,
      status: job.status,
      clipsDone: job.clips.filter((c) => c === 'd').length,
      clipsTotal: job.clips.length,
      clips: job.clips.join(''),
      ratio: ratioOf(job),
      fraction: fractionOf(job),
      error: job.error || null,
      note: job.note || null,
      outputDir: job.outputDir || null,
      mode: job.mode || null,
      elapsedMs: job.elapsedMs || (job.startedAt ? Date.now() - job.startedAt : 0),
    }));
  return { version: VERSION, jobs: list, encoder: encoderName, defaultOutputRoot };
}

/** Width over height of the clips, which shapes their thumbnails. */
function ratioOf(job) {
  const size = ffmpeg.targetDims(job.aspect, job.size) || job.source;
  return size.width && size.height ? size.width / size.height : 1;
}

function fractionOf(job) {
  if (job.status === 'done') return 1;
  if (job.copyFraction != null) return job.copyFraction;
  const done = job.clips.filter((c) => c === 'd').length;
  let partial = 0;
  job.active.forEach((value) => (partial += value));
  return job.clips.length ? Math.min(1, (done + partial) / job.clips.length) : 0;
}

/** Pushes state to open pages, at most four times a second. */
let pushTimer = null;
function push() {
  if (pushTimer || listeners.size === 0) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    const message = `data: ${JSON.stringify(snapshot())}\n\n`;
    listeners.forEach((res) => res.write(message));
  }, 250);
}

/** Turns the tail of ffmpeg's stderr into something a person can act on. */
function explain(stderr) {
  if (/No space left/i.test(stderr)) return 'The drive ran out of space. Free some room or choose another folder.';
  if (/Permission denied/i.test(stderr)) return 'Windows would not let the app write there. Choose another folder, or close any player that has a clip open.';
  if (/moov atom not found|Invalid data found/i.test(stderr)) return 'The video file is damaged or incomplete.';
  return stderr.trim().split(/\r?\n/).slice(-3).join(' ').slice(-300) || 'ffmpeg stopped unexpectedly.';
}

/** A folder that holds no earlier clips of the same name, so nothing gets overwritten. */
function freshOutputDir(root, baseName) {
  const clip = new RegExp(`^${baseName}_part\\d+\\.mp4$`, 'i');
  for (let n = 1; ; n++) {
    const dir = path.join(root, n === 1 ? baseName : `${baseName}_${n}`);
    if (!fs.existsSync(dir) || !fs.readdirSync(dir).some((name) => clip.test(name))) return ensureDir(dir);
  }
}

/** Runs ffmpeg as part of `job`, so that Stop can kill it. */
async function runForJob(job, args, onLine) {
  let child = null;
  const result = await ffmpeg.run(ffmpeg.FFMPEG, args, {
    onLine,
    onSpawn: (spawned) => {
      child = spawned;
      job.children.add(spawned);
    },
  });
  job.children.delete(child);
  return result;
}

function killChildren(job) {
  job.children.forEach((child) => child.kill());
}

/** One ffmpeg reads the source once and writes every clip. Returns false if it can't. */
async function copySplit(job, outputDir, baseName) {
  job.mode = 'instant copy';
  job.copyFraction = 0;
  const total = job.segments.length;
  const finished = [];
  const result = await runForJob(
    job,
    ffmpeg.buildSegmentArgs({
      inputPath: job.sourcePath,
      outputPattern: path.join(outputDir, `${baseName}_part%d.mp4`),
      segments: job.segments,
    }),
    (line) => {
      const seconds = ffmpeg.progressSeconds(line);
      if (seconds !== null) job.copyFraction = Math.min(0.99, seconds / job.durationSec);
      else if (/_part\d+\.mp4$/.test(line)) {
        finished.push(line);
        if (finished.length <= total) job.clips[finished.length - 1] = 'd';
      }
      push();
    }
  );

  const written = fs.readdirSync(outputDir).filter((name) => name.startsWith(`${baseName}_part`));
  if (result.code !== 0 || job.cancelRequested) {
    // Drop whatever was only half written; finished clips stay.
    const keep = new Set(finished.map((name) => path.basename(name)));
    written.filter((name) => !keep.has(name)).forEach((name) => fs.rmSync(path.join(outputDir, name), { force: true }));
    if (job.cancelRequested) return true;
    // Some codecs cannot be copied into MP4 at all; re-encoding handles those.
    if (finished.length === 0) return false;
    throw new Error(explain(result.stderr));
  }

  // Cuts can only land on keyframes, so the real number of clips may differ.
  if (written.length !== total) {
    job.note = `${written.length} clips instead of ${total}: this video can only be cut at its keyframes.`;
    job.clips = new Array(written.length);
  }
  job.clips.fill('d');
  return true;
}

/** Decoder found fastest, by kind of video and output, for as long as the app is open. */
const decoderChoices = new Map();

async function chooseDecoder(job, encoder, lanes, tempDir) {
  if (job.durationSec < MIN_TRIAL_VIDEO_SEC) return null;
  const { codec, width, height } = job.source;
  const key = [codec, width, height, job.aspect, job.size, job.background, job.speed].join('|');
  if (!decoderChoices.has(key)) {
    const choice = await ffmpeg.pickDecoder({
      encoder, lanes, durationSec: job.durationSec,
      runTrial: async (decoder, startSec, durSec, n) => {
        if (job.cancelRequested) return false;
        const { code } = await runForJob(job, ffmpeg.buildClipArgs({
          inputPath: job.sourcePath, outputPath: path.join(tempDir, `trial-${n}.mp4`), startSec, durSec,
          aspect: job.aspect, size: job.size, background: job.background, encoder, decoder, framing: job.framing,
          reencode: true, speed: job.speed, keepPitch: job.keepPitch, fps: job.source.fps,
        }));
        return code === 0;
      },
    });
    if (job.cancelRequested) return null;
    decoderChoices.set(key, choice);
  }
  return decoderChoices.get(key);
}

/** Names the parts a damaged source left empty or short, with where to look in the video. */
function damageNote(job, empty, short) {
  const all = [...empty, ...short].sort((a, b) => a - b);
  const clock = (sec) => {
    const s = Math.floor(sec);
    return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };
  const list = (parts) => {
    const names = parts.sort((a, b) => a - b).slice(0, 12).map((i) => `${i + 1} (${clock(job.segments[i].startSec * job.speed)})`);
    return names.join(', ') + (parts.length > 12 ? ` and ${parts.length - 12} more` : '');
  };
  return [
    `This video file is damaged or incomplete, so ${all.length} part${all.length === 1 ? ' is' : 's are'} affected.`,
    empty.length ? `Could not be made: ${list(empty)}.` : '',
    short.length ? `Shorter than planned: ${list(short)}.` : '',
    'Download or copy the video again, then split it again.',
  ].filter(Boolean).join(' ');
}

async function encodeSplit(job, outputDir, baseName, tempDir) {
  const needsPixels = job.aspect !== 'original' || job.overlays.length > 0 || job.speed !== 1;
  const encoder = needsPixels ? await ffmpeg.detectEncoder() : 'libx264';
  job.mode = encoder === 'libx264' ? 're-encode (software)' : `re-encode (${encoder.replace('h264_', '').toUpperCase()} hardware)`;
  job.copyFraction = null;

  const dims = ffmpeg.targetDims(job.aspect, job.size);
  let nextIndex = 0;
  let failure = null;
  let doneSec = 0;
  let working = 0;
  const workers = [];
  const empty = [];
  const short = [];
  const tuner = createLaneTuner({
    ...ffmpeg.concurrencyFor(encoder),
    windowMs: 8000,
    freeBytes: os.freemem,
    clipBytes: laneBytes(job.source, dims),
    reserveBytes: MEMORY_RESERVE,
  });
  const decoder = needsPixels ? await chooseDecoder(job, encoder, tuner.lanes, tempDir) : null;

  const worker = async () => {
    for (;;) {
      if (job.cancelRequested || failure || working > tuner.lanes) return;
      const i = nextIndex++;
      if (i >= job.segments.length) return;

      const segment = job.segments[i];
      const length = segment.endSec - segment.startSec;
      const outputPath = path.join(outputDir, `${baseName}_part${segment.index + 1}.mp4`);

      // Text goes through files so punctuation can't break filtergraph parsing.
      const overlays = job.overlays.map((overlay, n) => {
        const textFilePath = path.join(tempDir, `overlay-${segment.index + 1}-${n}.txt`);
        fs.writeFileSync(textFilePath, textForClip(overlay, segment.index + 1), 'utf8');
        return { ...overlay, textFilePath };
      });

      // ffmpeg reports success even when a damaged source gave it nothing to write.
      let reached = 0;
      const attempt = (useEncoder, useDecoder) => {
        reached = 0;
        const args = ffmpeg.buildClipArgs({
          inputPath: job.sourcePath, outputPath, startSec: segment.startSec, durSec: length,
          aspect: job.aspect, size: job.size, background: job.background, overlays, frameHeight: (dims || job.source).height, encoder: useEncoder, decoder: useDecoder, framing: job.framing,
          reencode: !needsPixels, speed: job.speed, keepPitch: job.keepPitch, fps: job.source.fps,
        });
        return runForJob(job, args, (text) => {
          const seconds = ffmpeg.progressSeconds(text);
          if (seconds === null) return;
          reached = Math.max(reached, seconds);
          job.active.set(i, Math.min(0.99, seconds / length));
          tune();
          push();
        });
      };

      job.clips[i] = 'r';
      push();
      let result = await attempt(encoder, decoder);
      // A hardware encoder that passed the startup probe can still reject a particular
      // stream, or run out of sessions; software always works.
      if (result.code !== 0 && (encoder !== 'libx264' || decoder) && !job.cancelRequested && !failure) {
        result = await attempt('libx264', null);
      }
      job.active.delete(i);

      if (result.code === 0 && reached < 0.1) {
        fs.rmSync(outputPath, { force: true });
        // A last sliver past the final frame is not damage, just nothing to show.
        if (length < 1 && i === job.segments.length - 1) job.clips.pop();
        else {
          job.clips[i] = 'f';
          empty.push(i);
        }
      } else if (result.code === 0) {
        // Damage at a clip's start still lets the timestamps reach its end, so measure the file.
        // The last clip counts its longer track: sound and picture often end at different times.
        const tracks = await ffmpeg.writtenSeconds(outputPath);
        const pick = i === job.segments.length - 1 ? Math.max : Math.min;
        if (Math.min(reached, tracks.length ? pick(...tracks) : reached) < length - 2) short.push(i);
        job.clips[i] = 'd';
        doneSec += length;
      } else {
        fs.rmSync(outputPath, { force: true });
        job.clips[i] = job.cancelRequested || failure ? 'w' : 'f';
        if (!job.cancelRequested && !failure) {
          failure = new Error(`Clip ${segment.index + 1} failed. ${explain(result.stderr)}`);
          killChildren(job);
        }
      }
      push();
    }
  };

  const addWorkers = () => {
    while (working < tuner.lanes && nextIndex < job.segments.length && !failure && !job.cancelRequested) {
      working += 1;
      workers.push(worker().catch((error) => { failure = failure || error; }).finally(() => { working -= 1; }));
    }
  };
  const tune = () => {
    let videoSec = doneSec;
    for (const [i, fraction] of job.active) videoSec += fraction * (job.segments[i].endSec - job.segments[i].startSec);
    tuner.update(videoSec, job.active.size, Date.now());
    addWorkers();
  };

  addWorkers();
  // By index: workers added while this waits are waited for too.
  for (let n = 0; n < workers.length; n += 1) await workers[n];
  if (failure) throw failure;
  if (!job.cancelRequested && empty.length === job.segments.length) throw new Error('The video file is damaged or incomplete.');
  if (empty.length || short.length) job.note = [job.note, damageNote(job, empty, short)].filter(Boolean).join(' ');
}

async function runJob(job) {
  if (job.status !== 'queued') return;
  job.status = 'running';
  job.startedAt = Date.now();
  push();
  const tempDir = path.join(tempRoot, job.id);

  try {
    ensureDir(tempDir);
    const baseName = job.title;
    const outputDir = freshOutputDir(job.outputRoot, baseName);
    job.outputDir = outputDir;

    job.framing = await ffmpeg.detectFraming(job.source, job.aspect, job.size, job.sourcePath);
    if (job.framing.crop) {
      job.note = `This video is already ${job.aspect} inside black bars, so the bars were removed.`;
    } else if (job.framing.fills && job.speed === 1 && job.overlays.length === 0 && job.source.codec === 'h264'
      && !ffmpeg.tooBigToCopy(job.source, ffmpeg.targetDims(job.aspect, job.size), job.size)) {
      job.note = `This video is already ${job.aspect}, so it was cut as it is, without re-encoding.`;
      job.aspect = 'original';
    }

    // Fast path: nothing to re-encode.
    const copied =
      job.speed === 1 &&
      ffmpeg.canStreamCopy(job.aspect, job.overlays.length > 0, job.segments) &&
      (await copySplit(job, outputDir, baseName));
    if (!copied) await encodeSplit(job, outputDir, baseName, tempDir);

    job.status = job.cancelRequested ? 'cancelled' : 'done';
  } catch (error) {
    job.status = 'failed';
    job.error = error instanceof Error ? error.message : String(error);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
    job.finishedAt = Date.now();
    job.elapsedMs = job.finishedAt - job.startedAt;
    push();
    cleanUploads(true);
  }
}

function enqueue(job) {
  jobs.set(job.id, job);
  // Jobs run one after another; clips inside a job are what run in parallel.
  queue = queue.then(() => runJob(job)).catch(() => {});
}

// ---------------------------------------------------------------------------
// routes
// ---------------------------------------------------------------------------

/** Probes a chosen file, remembers it, and describes it to the page. */
async function addSource(target, name) {
  const info = await ffmpeg.probe(target);
  if (info.durationSec <= 0 || !info.width) return null;
  sources.set(target, info);
  return {
    path: target,
    name: name || path.basename(target),
    durationSec: info.durationSec,
    width: info.width,
    height: info.height,
    sizeBytes: fs.statSync(target).size,
    suggestedOutputRoot: suggestOutputRoot(target),
  };
}

const NOT_A_VIDEO = 'That file could not be read as a video.';

function clipSeconds(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 1 ? number : fallback;
}

/** How many times faster the clips play: 0.5 to 2, or 1 when it isn't a usable number. */
function speedOf(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(Math.min(2, Math.max(0.5, number)) * 100) / 100 : 1;
}

/** Validates the split settings; returns `{ segments }` or `{ error }`. */
function buildSegments(config, durationSec) {
  let segments;
  if (config.mode === 'random') {
    const min = clipSeconds(config.randomMin, 0);
    const max = clipSeconds(config.randomMax, 0);
    if (!min || max < min) return { error: 'Set a minimum of at least 1 second, and a maximum no smaller than it.' };
    if (durationSec / min > MAX_CLIPS) return { error: `That would make more than ${MAX_CLIPS} clips. Use longer clips.` };
    segments = computeRandomSegments(durationSec, min, max);
  } else {
    const seconds = clipSeconds(config.fixedSeconds, 0);
    if (!seconds) return { error: 'Clips must be at least 1 second long.' };
    if (durationSec / seconds > MAX_CLIPS) return { error: `That would make more than ${MAX_CLIPS} clips. Use longer clips.` };
    segments = computeFixedSegments(durationSec, seconds);
  }
  return segments.length ? { segments } : { error: 'Those settings produce no clips.' };
}

function streamSource(req, res, target) {
  if (!sources.has(target) || !fs.existsSync(target)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  return streamFile(req, res, target);
}

/** The finished clip a request names by job id and part number, never by path. */
function clipFor(url) {
  const job = jobs.get(url.searchParams.get('job') || '');
  const i = Number(url.searchParams.get('part')) - 1;
  if (!job || !job.outputDir || !Number.isInteger(i) || i < 0 || i >= job.clips.length) return null;
  return { job, i, state: job.clips[i], file: path.join(job.outputDir, `${job.title}_part${i + 1}.mp4`) };
}

function streamClip(req, res, url) {
  const clip = clipFor(url);
  if (!clip || clip.state !== 'd' || !fs.existsSync(clip.file)) return sendJson(res, 404, { error: 'That part is not ready yet.' });
  return streamFile(req, res, clip.file);
}

/** Small JPEGs by key. About 4 KB each, so a few hundred cost next to nothing. */
const thumbs = new Map();
const MAX_THUMBS = 1500;
let thumbQueue = Promise.resolve();

/** One ffmpeg at a time on one thread, so pictures never compete with the split itself. */
function thumbnail(key, file, atSec) {
  if (thumbs.has(key)) return thumbs.get(key);
  const made = thumbQueue.then(() => ffmpeg.grabFrame(file, atSec));
  thumbQueue = made.catch(() => {});
  thumbs.set(key, made);
  if (thumbs.size > MAX_THUMBS) thumbs.delete(thumbs.keys().next().value);
  return made;
}

/**
 * A finished part's picture, or for the part being cut, the source frame it has reached.
 * The live one is a raw still every few seconds: a real video feed would slow the split.
 */
async function sendThumb(res, url) {
  const clip = clipFor(url);
  let image = null;
  if (clip && clip.state === 'd') {
    image = await thumbnail(`${clip.job.id}:${clip.i}`, clip.file, 1);
  } else if (clip && clip.state === 'r') {
    const segment = clip.job.segments[clip.i];
    const reached = (segment.endSec - segment.startSec) * (clip.job.active.get(clip.i) || 0);
    const at = (segment.startSec + Math.floor(reached / 4) * 4) * clip.job.speed;
    image = await thumbnail(`${clip.job.id}:live:${at}`, clip.job.sourcePath, at);
  }
  if (!image || !image.length) {
    res.writeHead(404, { 'Cache-Control': 'no-store' });
    return res.end();
  }
  res.writeHead(200, {
    'Content-Type': 'image/jpeg',
    'Content-Length': image.length,
    'Cache-Control': clip.state === 'd' ? 'private, max-age=3600' : 'no-store',
  });
  return res.end(image);
}

function streamFile(req, res, target) {
  const size = fs.statSync(target).size;
  const type = MIME[path.extname(target).toLowerCase()] || 'application/octet-stream';
  const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let start = 0;
  let end = size - 1;
  if (match && (match[1] || match[2])) {
    if (match[1]) {
      start = Number(match[1]);
      if (match[2]) end = Math.min(end, Number(match[2]));
    } else {
      start = Math.max(0, size - Number(match[2]));
    }
    if (start > end || start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, 'Content-Type': type });
  } else {
    res.writeHead(200, { 'Content-Length': size, 'Content-Type': type, 'Accept-Ranges': 'bytes' });
  }
  const stream = fs.createReadStream(target, { start, end });
  res.on('close', () => stream.destroy());
  stream.on('error', () => res.destroy());
  return stream.pipe(res);
}

async function receiveUpload(req, res, url) {
  // Raw binary body rather than multipart: the browser can post a File directly, so
  // there is no parser to get wrong and no size ceiling to worry about.
  const rawName = url.searchParams.get('name') || 'upload.mp4';
  const safeName = path.basename(rawName).replace(/[^A-Za-z0-9._ -]+/g, '_');
  if (!VIDEO_EXTENSIONS.has(path.extname(safeName).toLowerCase())) {
    return sendJson(res, 400, { error: 'Unsupported file type. Use MP4, MOV, MKV, AVI, WEBM or M4V.' });
  }

  const uploadDir = ensureDir(path.join(tempRoot, 'uploads'));
  const target = path.join(uploadDir, `${Date.now()}-${safeName}`);

  // Uploading duplicates the file. Long videos routinely exceed a system drive's free
  // space, so refuse up front rather than dying part-way through the copy.
  const incoming = Number(req.headers['content-length']) || 0;
  const available = freeSpace(uploadDir);
  if (incoming && available !== null && incoming > available - 1024 ** 3) {
    return sendJson(res, 507, {
      error:
        `Not enough free space to copy this file. It needs ${formatBytes(incoming)} ` +
        `but only ${formatBytes(available)} is free on ${path.parse(uploadDir).root}. ` +
        `Use "Browse" instead: it reads the file where it already is.`,
    });
  }

  try {
    await require('stream/promises').pipeline(req, fs.createWriteStream(target));
  } catch (error) {
    fs.rmSync(target, { force: true });
    throw error;
  }

  const source = await addSource(target, safeName);
  if (!source) {
    fs.rmSync(target, { force: true });
    return sendJson(res, 400, { error: NOT_A_VIDEO });
  }
  uploads.push(target);
  return sendJson(res, 200, source);
}

async function createJob(req, res) {
  const body = await readJsonBody(req);
  const source = sources.get(body.sourcePath);
  if (!source || !fs.existsSync(body.sourcePath)) {
    return sendJson(res, 400, { error: 'Source video not found. Choose it again.' });
  }

  // Speed comes first: lengths are cut from the video as it will play.
  const speed = speedOf(body.speed);
  const durationSec = source.durationSec / speed;
  const { segments, error } = buildSegments(body, durationSec);
  if (error) return sendJson(res, 400, { error });

  const outputRoot = String(body.outputRoot || '').trim().replace(/^"|"$/g, '') || suggestOutputRoot(body.sourcePath);
  if (!path.isAbsolute(outputRoot)) {
    return sendJson(res, 400, { error: 'Enter a full folder path, such as D:\\Clips.' });
  }
  try {
    ensureDir(outputRoot);
  } catch {
    return sendJson(res, 400, { error: `That folder cannot be used: ${outputRoot}` });
  }

  // Clips together weigh roughly as much as the source; warn before filling a disk.
  const sourceBytes = fs.statSync(body.sourcePath).size / speed;
  const outputFree = freeSpace(outputRoot);
  if (outputFree !== null && sourceBytes > outputFree - 512 * 1024 ** 2) {
    return sendJson(res, 507, {
      error:
        `Not enough space in ${outputRoot}. The clips need about ${formatBytes(sourceBytes)} ` +
        `but only ${formatBytes(outputFree)} is free. Choose a folder on a drive with more room.`,
    });
  }

  const overlays = (Array.isArray(body.overlays) ? body.overlays : []).slice(0, 2).map(sanitizeOverlay).filter(Boolean);
  const job = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: sanitizeTitle(String(body.title || path.parse(body.sourcePath).name).slice(0, 80)),
    sourcePath: body.sourcePath,
    source,
    durationSec,
    speed,
    keepPitch: body.keepPitch !== false,
    segments,
    aspect: ASPECTS.has(body.aspect) ? body.aspect : '9:16',
    background: BACKGROUNDS.has(body.background) ? body.background : 'blur',
    size: body.size === 'small' ? 'small' : 'full',
    overlays,
    outputRoot,
    status: 'queued',
    clips: new Array(segments.length).fill('w'),
    active: new Map(),
    children: new Set(),
    cancelRequested: false,
    createdAt: Date.now(),
  };

  enqueue(job);
  return sendJson(res, 200, { id: job.id });
}

const busy = () => Array.from(jobs.values()).some((j) => j.status === 'queued' || j.status === 'running');

function shutdown() {
  jobs.forEach((job) => {
    job.cancelRequested = true;
    killChildren(job);
  });
  // After ffmpeg has let go of the files.
  setTimeout(() => {
    cleanUploads(false);
    process.exit(0);
  }, 300);
}

async function handleApi(req, res, url) {
  const route = `${req.method} ${url.pathname}`;

  switch (route) {
    case 'GET /api/ping':
      return sendJson(res, 200, { app: 'split-video', version: VERSION });

    case 'GET /api/events': {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify(snapshot())}\n\n`);
      listeners.add(res);
      res.on('close', () => {
        listeners.delete(res);
        lastSeen = Date.now();
      });
      return;
    }

    case 'GET /api/fonts':
      return sendJson(res, 200, Array.from(FONTS, ([id, { label }]) => ({ id, label })));

    case 'GET /api/font': {
      const font = FONTS.get(url.searchParams.get('id'));
      if (!font) return sendJson(res, 404, { error: 'Unknown font' });
      const data = fs.readFileSync(font.file);
      res.writeHead(200, { 'Content-Type': 'font/ttf', 'Content-Length': data.length, 'Cache-Control': 'private, max-age=3600' });
      return res.end(data);
    }

    case 'GET /api/video':
      return streamSource(req, res, url.searchParams.get('path') || '');

    case 'GET /api/clip':
      return streamClip(req, res, url);

    case 'GET /api/thumb':
      return sendThumb(res, url);

    case 'POST /api/browse': {
      const picked = await pickWith('video');
      if (!picked) return sendJson(res, 200, { cancelled: true });
      const source = await addSource(picked);
      return source ? sendJson(res, 200, source) : sendJson(res, 400, { error: NOT_A_VIDEO });
    }

    case 'POST /api/browse-folder': {
      const picked = await pickWith('folder');
      return sendJson(res, 200, picked ? { path: picked } : { cancelled: true });
    }

    // A path typed by hand: the fallback when no native dialog is available.
    case 'POST /api/use-path': {
      const body = await readJsonBody(req);
      const target = String(body.path || '').trim().replace(/^"|"$/g, '');
      if (!target || !fs.existsSync(target)) return sendJson(res, 400, { error: 'That path does not exist on this computer.' });
      if (!fs.statSync(target).isFile()) return sendJson(res, 400, { error: 'That path is a folder, not a video file.' });
      const source = await addSource(target);
      return source ? sendJson(res, 200, source) : sendJson(res, 400, { error: NOT_A_VIDEO });
    }

    case 'POST /api/upload':
      return receiveUpload(req, res, url);

    case 'POST /api/preview': {
      const body = await readJsonBody(req);
      const { segments, error } = buildSegments(body, (Number(body.durationSec) || 0) / speedOf(body.speed));
      if (error) return sendJson(res, 200, { count: 0, durations: [], error });
      return sendJson(res, 200, {
        count: segments.length,
        durations: segments.slice(0, 500).map((s) => Number((s.endSec - s.startSec).toFixed(2))),
      });
    }

    case 'POST /api/jobs':
      return createJob(req, res);

    case 'POST /api/jobs/cancel': {
      const body = await readJsonBody(req);
      const job = jobs.get(body.id);
      if (job && (job.status === 'queued' || job.status === 'running')) {
        job.cancelRequested = true;
        if (job.status === 'queued') job.status = 'cancelled';
        killChildren(job);
        push();
      }
      return sendJson(res, 200, { ok: true });
    }

    // Takes a job id, never a path, so it can only open folders this app wrote to.
    case 'POST /api/open': {
      const body = await readJsonBody(req);
      const job = jobs.get(body.id);
      if (job && job.outputDir) openInFileManager(job.outputDir);
      return sendJson(res, 200, { ok: true });
    }

    case 'POST /api/quit':
      sendJson(res, 200, { ok: true });
      return shutdown();

    default:
      return sendJson(res, 404, { error: 'Unknown endpoint' });
  }
}

/** Rejects DNS-rebinding (wrong Host) and cross-site requests (wrong Origin). */
function isLocalRequest(req) {
  const { port } = server.address();
  const hosts = [`${HOST}:${port}`, `localhost:${port}`];
  const origin = req.headers.origin;
  return hosts.includes(req.headers.host) && (!origin || hosts.some((h) => origin === `http://${h}`));
}

const server = http.createServer(async (req, res) => {
  try {
    if (!isLocalRequest(req)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      return res.end('Forbidden');
    }
    const url = new URL(req.url, `http://${HOST}`);
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);

    if (url.pathname === '/' || url.pathname === '/index.html') {
      const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Frame-Options': 'DENY',
      });
      return res.end(html);
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('Not found');
  } catch (error) {
    if (res.headersSent) return res.destroy();
    return sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) });
  }
});

// A multi-gigabyte upload over localhost can easily exceed Node's 300s default, which
// would abort the transfer part-way. There is no attacker here to starve — the socket
// is bound to loopback — so the limit is removed rather than merely raised.
server.requestTimeout = 0;
server.headersTimeout = 0;
server.timeout = 0;

/**
 * Deletes the temporary copies made by this run's uploads once no split needs them.
 * `keepLatest` spares the newest: it is still on the page, and may be split again.
 */
function cleanUploads(keepLatest) {
  const inUse = new Set(Array.from(jobs.values())
    .filter((job) => job.status === 'queued' || job.status === 'running')
    .map((job) => job.sourcePath));
  const latest = keepLatest ? uploads[uploads.length - 1] : null;
  for (const file of [...uploads]) {
    if (file === latest || inUse.has(file)) continue;
    try {
      fs.rmSync(file, { force: true });
      uploads.splice(uploads.indexOf(file), 1);
      sources.delete(file);
    } catch { /* still open; the next split or launch tries again */ }
  }
}

/** Removes upload copies and job scratch left behind by earlier runs. */
function cleanTemp() {
  const old = Date.now() - 24 * 3600 * 1000;
  for (const dir of [tempRoot, path.join(tempRoot, 'uploads')]) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { continue; }
    for (const name of names) {
      const target = path.join(dir, name);
      try {
        if (name !== 'uploads' && fs.statSync(target).mtimeMs < old) fs.rmSync(target, { recursive: true, force: true });
      } catch { /* in use */ }
    }
  }
}

/** Asks whatever is on `port` a question; resolves to '' when nothing useful answers. */
function ask(port, method, route, until = () => false) {
  return new Promise((resolve) => {
    let raw = '';
    const done = () => resolve(raw);
    const req = http.request({ host: HOST, port, path: route, method, timeout: 1500 }, (res) => {
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        raw += chunk;
        if (until(raw)) { done(); req.destroy(); }
      });
      res.on('end', done);
      res.on('error', done);
    });
    req.on('timeout', () => { done(); req.destroy(); });
    req.on('error', done);
    req.end();
  });
}

/** True when version `a` is older than `b`. Copies from before versions existed report none. */
function isOlder(a, b) {
  const [x, y] = [a, b].map((v) => String(v || '0').split('.').map(Number));
  for (let i = 0; i < 3; i += 1) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0);
  return false;
}

/**
 * What to do about a port that is taken: 'free' it was an older copy of this app, now
 * closed; 'same' a copy worth showing instead; 'other' another program. An older copy used
 * to be shown as it was, so a new version seemed to have changed nothing. One that is in
 * the middle of a split is left alone.
 */
async function claimPort(port) {
  const ping = await ask(port, 'GET', '/api/ping');
  if (!ping.includes('"split-video"')) return 'other';
  let running = null;
  try { running = JSON.parse(ping).version; } catch { /* treated as old */ }
  if (!isOlder(running, VERSION)) return 'same';
  const state = await ask(port, 'GET', '/api/events', (raw) => raw.includes('\n\n'));
  if (!state.startsWith('data:') || /"status":"(queued|running)"/.test(state)) return 'same';
  await ask(port, 'POST', '/api/quit');
  for (let i = 0; i < 40; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    if (!(await ask(port, 'GET', '/api/ping'))) return 'free';
  }
  return 'same';
}

let port = Number(process.env.PORT) || DEFAULT_PORT;
const lastPort = port + 19;

server.on('error', async (error) => {
  if (error && error.code === 'EADDRINUSE') {
    const claim = await claimPort(port);
    if (claim === 'free') return server.listen(port, HOST);
    // Launched twice: show the running one instead of starting another.
    if (claim === 'same') {
      if (!process.env.SPLIT_VIDEO_NO_OPEN) openWindow(`http://${HOST}:${port}`);
      return setTimeout(() => process.exit(0), 500);
    }
    if (port < lastPort) return server.listen(++port, HOST);
  }
  console.error('Failed to start:', error);
  process.exit(1);
});

server.once('listening', () => {
  const url = `http://${HOST}:${port}`;
  console.log(`Split Video is running at ${url}`);
  console.log(`ffmpeg: ${ffmpeg.FFMPEG}`);
  console.log(`Output: ${defaultOutputRoot}`);
  if (!process.env.SPLIT_VIDEO_NO_OPEN) openWindow(url);
  warmPicker();

  // Probe once in the background so the first split doesn't wait for it.
  ffmpeg.detectEncoder().then((name) => {
    encoderName = name;
    console.log(`Encoder: ${name}`);
    push();
  });

  setInterval(() => listeners.forEach((res) => res.write(': keep-alive\n\n')), 20000).unref();
  if (process.pkg) {
    setInterval(() => {
      if (listeners.size || busy()) lastSeen = Date.now();
      else if (Date.now() - lastSeen > IDLE_EXIT_MS) shutdown();
    }, 10000).unref();
  }
});

ensureDir(tempRoot);
cleanTemp();
server.listen(port, HOST);
