/**
 * Clears temporary files by itself: imported working copies, filmstrip frames and text
 * scratch that no job needs any more. Runs at launch and after every split.
 *
 * Finished clips and the user's own videos live elsewhere and are never touched.
 */
import { Directory, File, Paths } from 'expo-file-system';

import { useAppStore } from '@/store/useAppStore';
import { useQueueStore } from '@/store/useQueueStore';

/** Copies of picked, downloaded or shared videos. */
const IMPORT_FOLDERS = ['ImagePicker', 'DocumentPicker', 'imports'];
const THUMBNAIL_FOLDER = 'VideoThumbnails';
const SCRATCH_FOLDER = 'split-temp';

/** An import still being copied in belongs to no job yet, so recent files are left alone. */
const MIN_AGE_MS = 10 * 60 * 1000;

function baseName(uri: string): string {
  const last = uri.split('/').pop() ?? '';
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

function sweep(folder: Directory, keep: Set<string>, before: number): void {
  if (!folder.exists) return;
  for (const entry of folder.list()) {
    try {
      if (entry instanceof Directory) {
        sweep(entry, keep, before);
        continue;
      }
      const modified = entry.modificationTime;
      if (!modified || modified > before || keep.has(baseName(entry.uri))) continue;
      entry.delete();
    } catch {
      // In use or already gone; the next run tries again.
    }
  }
}

export function clearTemporaryFiles(): void {
  const { videoUri } = useAppStore.getState();
  const { jobs } = useQueueStore.getState();
  // A failed job keeps its video so that Retry works, until it is removed from the list.
  const needed = jobs.filter((job) => job.status !== 'done' && job.status !== 'cancelled');
  const keep = new Set([...needed.map((job) => job.sourceUri), ...(videoUri ? [videoUri] : [])].map(baseName));
  const before = Date.now() - MIN_AGE_MS;

  const folders = [...IMPORT_FOLDERS];
  // The frames belong to the video on the Import screen while there is one.
  if (!videoUri) folders.push(THUMBNAIL_FOLDER);
  if (!jobs.some((job) => job.status === 'running')) folders.push(SCRATCH_FOLDER);

  for (const name of folders) {
    try {
      sweep(new Directory(Paths.cache, name), keep, before);
    } catch {
      // Tidying up must never break a split.
    }
  }
}
