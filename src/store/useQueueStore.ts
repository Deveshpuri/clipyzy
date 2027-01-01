import { Directory, File, Paths } from 'expo-file-system';
import { create } from 'zustand';

import type { OverlayInput } from '@/services/videoProcessor';
import type { Aspect, AlbumMode, Background } from '@/store/useAppStore';
import type { OutputSize } from '../../shared/outputSize';
import type { Segment } from '@/utils/segments';

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

/** Everything needed to export one video, captured when the job is queued. */
export type JobRequest = {
  title: string;
  sourceUri: string;
  videoAssetId: string | null;
  /** In finished-clip seconds: at 2x, a clip covers twice as much of the source. */
  segments: Segment[];
  /** Absent on jobs queued by older versions, which played at the source's speed. */
  speed?: number;
  keepPitch?: boolean;
  aspect: Aspect;
  background: Background;
  /** Absent on jobs queued by older versions, which were all full size. */
  size?: OutputSize;
  /** Audio track index (ffmpeg a:N), 'none', or null/absent for the file's default. */
  audioTrack?: number | 'none' | null;
  /** Up to `MAX_BLOCKS` independent text blocks, in draw order. Omitted when overlays are off. */
  overlay?: OverlayInput[];
  albumMode: AlbumMode;
  albumName: string;
  albumId: string | null;
  removeOriginal: boolean;
};

export type Job = JobRequest & {
  id: string;
  status: JobStatus;
  /** Clips finished so far. */
  clipsDone: number;
  clipsTotal: number;
  /** 0..1 within this job. */
  fraction: number;
  error?: string;
  createdAt: number;
  /** Set when the user asks to stop; the runner checks it between clips. */
  cancelRequested: boolean;
};

type QueueState = {
  jobs: Job[];
  enqueue: (request: JobRequest) => string;
  patch: (id: string, changes: Partial<Job>) => void;
  requestCancel: (id: string) => void;
  /** Puts a failed or stopped job back in line with its counters cleared. */
  retry: (id: string) => void;
  remove: (id: string) => void;
  clearFinished: () => void;
};

const stateFile = new File(new Directory(Paths.document), 'device-queue.json');

/**
 * Reads the queue back from disk.
 *
 * Without this, force-killing the app — or Android reclaiming it, which aggressive
 * vendor battery managers do routinely — lost every queued job silently. A user who
 * queued five videos and switched apps came back to an empty queue with no explanation.
 *
 * A job that was mid-export when the process died is restored as `queued` rather than
 * `running`: nothing is actually running any more, and leaving it marked running would
 * strand it forever behind a runner that never picks it up.
 */
function loadJobs(): Job[] {
  try {
    if (!stateFile.exists) return [];
    const parsed = JSON.parse(stateFile.textSync()) as Job[];
    if (!Array.isArray(parsed)) return [];
    return parsed.map((job) =>
      job.status === 'running' ? { ...job, status: 'queued', fraction: 0, cancelRequested: false } : job
    );
  } catch {
    return [];
  }
}

function persist(jobs: Job[]): void {
  try {
    stateFile.write(JSON.stringify(jobs));
  } catch {
    // Non-fatal: the queue is still correct in memory for this run.
  }
}

export const useQueueStore = create<QueueState>((set) => ({
  jobs: loadJobs(),

  enqueue: (request) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    set((state) => {
      const jobs: Job[] = [
        ...state.jobs,
        {
          ...request,
          id,
          status: 'queued',
          clipsDone: 0,
          clipsTotal: request.segments.length,
          fraction: 0,
          createdAt: Date.now(),
          cancelRequested: false,
        },
      ];
      persist(jobs);
      return { jobs };
    });
    return id;
  },

  patch: (id, changes) =>
    set((state) => {
      const jobs = state.jobs.map((job) => (job.id === id ? { ...job, ...changes } : job));
      // Progress ticks arrive many times a second and are reset on reload anyway, so
      // writing the file for them only costs the split time.
      const progressOnly = Object.keys(changes).every((key) => key === 'fraction' || key === 'clipsDone');
      if (!progressOnly) persist(jobs);
      return { jobs };
    }),

  requestCancel: (id) =>
    set((state) => {
      const jobs: Job[] = state.jobs.map((job) => {
        if (job.id !== id) return job;
        // A job that hasn't started can be dropped outright; a running one has to
        // wait for the runner to notice between clips.
        if (job.status === 'queued') return { ...job, status: 'cancelled' as const, cancelRequested: true };
        return { ...job, cancelRequested: true };
      });
      persist(jobs);
      return { jobs };
    }),

  retry: (id) =>
    set((state) => {
      const jobs = state.jobs.map((job) =>
        job.id === id
          ? { ...job, status: 'queued' as const, cancelRequested: false, clipsDone: 0, fraction: 0, error: undefined }
          : job
      );
      persist(jobs);
      return { jobs };
    }),

  remove: (id) =>
    set((state) => {
      const jobs = state.jobs.filter((job) => job.id !== id);
      persist(jobs);
      return { jobs };
    }),

  clearFinished: () =>
    set((state) => {
      const jobs = state.jobs.filter((job) => job.status === 'queued' || job.status === 'running');
      persist(jobs);
      return { jobs };
    }),
}));
