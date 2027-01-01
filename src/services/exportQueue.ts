/**
 * Runs queued export jobs one at a time.
 *
 * One job at a time: clips within a job may already share the hardware encoder (see
 * shared/laneTuner.js), and a second job would only compete with them for
 * encoder sessions, battery and heat. It also keeps progress reporting meaningful.
 */
import { File } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';

import {
  acquireService,
  ensureNotificationPermission,
  releaseService,
  showExportResult,
  updateExport,
} from '../../modules/export-service';
import { exportSegments, type ClipExportResult } from '@/services/videoProcessor';
import { clearTemporaryFiles } from '@/services/cacheCleanup';
import { useQueueStore, type Job } from '@/store/useQueueStore';
import { rememberSavedClip } from '@/utils/clipsDirectory';

let pumping = false;

/** Android drops notification updates that arrive too fast, and FFmpeg reports many a second. */
const NOTIFY_INTERVAL_MS = 500;
let lastNotifiedAt = 0;

/**
 * Kicks the runner if it isn't already draining the queue. Safe to call repeatedly,
 * and safe to call when there is nothing to do — app launch does exactly that.
 */
export function startQueue(): void {
  if (pumping) return;
  // Checked before committing to a run so that launching the app with an empty queue
  // does not start a foreground service and immediately stop it again. Android 15
  // counts those starts, and a notification that flickers up and vanishes reads as a
  // bug to anyone who catches it.
  const hasWork = useQueueStore.getState().jobs.some((job) => job.status === 'queued');
  if (!hasWork) return;

  pumping = true;
  void pump();
}

async function pump(): Promise<void> {
  // Started while the app is foregrounded — either the user just tapped Export, or the
  // app has just launched with jobs left over — which is what Android requires to
  // launch a foreground service.
  acquireService('Splitting video', 'Starting…');
  // After the service start, and not awaited: the split never waits on the answer.
  void ensureNotificationPermission();
  try {
    for (;;) {
      const next = useQueueStore.getState().jobs.find((job) => job.status === 'queued');
      if (!next) break;
      await runJob(next.id);
    }
  } finally {
    pumping = false;
    releaseService();
  }
}

function jobById(id: string): Job | undefined {
  return useQueueStore.getState().jobs.find((job) => job.id === id);
}

async function runJob(id: string): Promise<void> {
  const { patch } = useQueueStore.getState();
  const job = jobById(id);
  if (!job) return;

  if (job.cancelRequested) {
    patch(id, { status: 'cancelled' });
    return;
  }

  patch(id, { status: 'running', clipsDone: 0, fraction: 0, error: undefined });
  // Indeterminate until the first progress report, which also replaces the previous job's 100%.
  updateExport(`Splitting into ${job.clipsTotal} clips…`, -1);
  lastNotifiedAt = 0;

  try {
    const results = await exportSegments({
      sourceUri: job.sourceUri,
      segments: job.segments,
      speed: job.speed,
      keepPitch: job.keepPitch,
      aspect: job.aspect,
      background: job.background,
      size: job.size,
      audioTrack: job.audioTrack ?? null,
      title: job.title,
      overlay: job.overlay,
      shouldCancel: () => jobById(id)?.cancelRequested ?? false,
      onProgress: (progress) => {
        patch(id, { clipsDone: progress.clipIndex, fraction: progress.overallFraction });
        updateNotification(progress.clipIndex + 1, progress.clipCount);
      },
    });

    let galleryNote: string | undefined;
    if (results.length > 0) {
      updateExport(`Saving ${results.length} clips to gallery…`, 100);
      const gallery = await saveToGallery(job, results);

      if (gallery.failed > 0) {
        // Not a failed export. The clips exist — they were cut, and the ones that did
        // save are in the gallery. Saying "Failed" over a full phone threw away the
        // whole run in the user's eyes when most of it had worked.
        galleryNote =
          gallery.saved === 0
            ? `Cut ${results.length} clips but none could be saved to the gallery, so they are in the Library tab. ${gallery.reason ?? ''} This is usually the phone being out of space.`.trim()
            : `${gallery.saved} saved · ${gallery.failed} could not be saved to the gallery (usually no space left) and stayed in the Library tab.`;
      }
    }

    // After the gallery step: an app killed during it starts the job again, from the source.
    // A stopped job never comes back for its source either.
    cleanupSource(job);

    if (jobById(id)?.cancelRequested) {
      // Clips finished before the cancel landed are already saved, so report how far it got.
      patch(id, { status: 'cancelled', clipsDone: results.length, fraction: 0 });
      return;
    }

    await removeOriginalIfRequested(job);
    patch(id, { status: 'done', clipsDone: results.length, fraction: 1, error: galleryNote });
    showExportResult(
      id,
      galleryNote ? 'Split finished with a problem' : 'Split complete',
      `${job.title || 'Video'}: ${galleryNote ?? `${results.length} clips saved to your gallery.`}`
    );
  } catch (error) {
    patch(id, {
      status: 'failed',
      error: error instanceof Error ? error.message : 'Export failed.',
    });
    // The error itself can be 500 characters of FFmpeg log; the app shows it in full.
    showExportResult(id, 'Split failed', `${job.title || 'Video'}: tap to see what went wrong.`);
  } finally {
    clearTemporaryFiles();
  }
}

/** Notification line: current clip, how many remain, and overall queue percentage. */
function updateNotification(clipNumber: number, clipCount: number): void {
  const now = Date.now();
  if (now - lastNotifiedAt < NOTIFY_INTERVAL_MS) return;
  lastNotifiedAt = now;

  const jobs = useQueueStore.getState().jobs;
  const active = jobs.filter((job) => job.status === 'running' || job.status === 'queued');

  const totalClips = active.reduce((sum, job) => sum + job.clipsTotal, 0);
  const doneClips = active.reduce(
    (sum, job) => sum + (job.status === 'running' ? job.fraction * job.clipsTotal : 0),
    0
  );
  const percent = totalClips > 0 ? Math.round((doneClips / totalClips) * 100) : 0;
  const clipsLeft = Math.max(0, Math.round(totalClips - doneClips));

  const queuedVideos = active.filter((job) => job.status === 'queued').length;
  const queuedSuffix = queuedVideos > 0 ? ` · +${queuedVideos} queued` : '';

  updateExport(`Clip ${clipNumber} of ${clipCount} · ${clipsLeft} left · ${percent}%${queuedSuffix}`, percent);
}

/**
 * Moves finished clips into the gallery, and refuses to lose the whole job over it.
 *
 * Android can only copy a clip in, so each one's private copy is deleted as soon as the
 * gallery has it: a split takes the room of its clips once, not twice. The Library keeps
 * listing it from there. Each clip is tried on its own, and one the gallery refuses (a
 * full phone, usually) simply stays in the app.
 */
async function saveToGallery(
  job: Job,
  results: ClipExportResult[]
): Promise<{ saved: number; failed: number; reason: string | null }> {
  let saved = 0;
  let failed = 0;
  let reason: string | null = null;
  let album: string | null = job.albumMode === 'existing' ? job.albumId : null;

  for (const { file } of results) {
    const { name } = file;
    try {
      let asset: MediaLibrary.Asset | null = null;
      if (job.albumMode === 'new' && !album) {
        const opened = await openNewAlbum(job.albumName.trim(), file.uri);
        album = opened.albumId;
        asset = opened.asset;
      }
      asset ??= await saveClip(file.uri, album);
      saved += 1;
      rememberSavedClip({ uri: asset.uri, name, modifiedAt: Date.now(), assetId: asset.id });
      file.delete();
    } catch (error) {
      if (file.exists) {
        failed += 1;
        reason ??= error instanceof Error ? error.message : 'Could not save to the gallery.';
      }
    }
  }
  return { saved, failed, reason };
}

/** Saved loose when the album refuses it: better in the wrong place than nowhere. */
async function saveClip(uri: string, album: string | null): Promise<MediaLibrary.Asset> {
  if (album) {
    try {
      return await MediaLibrary.createAssetAsync(uri, album);
    } catch {
      // Falls through.
    }
  }
  return MediaLibrary.createAssetAsync(uri);
}

/**
 * Finds the album, or creates it around the first clip. Created from the file rather than
 * from a saved asset: moving an asset can raise a system prompt, which nobody would see
 * while the split runs in the background.
 */
async function openNewAlbum(
  name: string,
  firstClipUri: string
): Promise<{ albumId: string | null; asset: MediaLibrary.Asset | null }> {
  try {
    const existing = await MediaLibrary.getAlbumAsync(name);
    if (existing) return { albumId: existing.id, asset: null };
    const created = await MediaLibrary.createAlbumAsync(name, undefined, false, firstClipUri);
    const { assets } = await MediaLibrary.getAssetsAsync({ album: created.id, mediaType: 'video', first: 1 });
    return { albumId: created.id, asset: assets[0] ?? null };
  } catch {
    return { albumId: null, asset: null };
  }
}

/** Removes the app-private working copy of the source, not the gallery original. */
function cleanupSource(job: Job): void {
  try {
    const workingCopy = new File(job.sourceUri);
    if (workingCopy.exists) workingCopy.delete();
  } catch {
    // Best-effort; a successful export shouldn't fail over this.
  }
}

async function removeOriginalIfRequested(job: Job): Promise<void> {
  if (!job.removeOriginal || !job.videoAssetId) return;
  try {
    await MediaLibrary.deleteAssetsAsync([job.videoAssetId]);
  } catch {
    // The user may decline the OS confirmation prompt; not fatal.
  }
}
