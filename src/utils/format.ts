/** Human-readable byte sizes: 1.4 GB, 812 MB, 40 KB. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${Math.round(bytes / 1024 / 1024)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

/**
 * Rough wall-clock estimate for shifting `bytes` at `bytesPerSecond`.
 *
 * Presented to the user as an estimate and nothing more — real mobile uplink varies far
 * too much to promise a number, so callers should phrase it as "about".
 */
export function estimateTransferSeconds(bytes: number, bytesPerSecond: number): number {
  if (bytesPerSecond <= 0) return Number.POSITIVE_INFINITY;
  return bytes / bytesPerSecond;
}

/** Compact duration for estimates and countdowns: "2h 5m", "12m", "45s". */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return 'unknown';
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))}s`;

  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;

  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  if (hours < 24) return restMinutes > 0 ? `${hours}h ${restMinutes}m` : `${hours}h`;

  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours > 0 ? `${days}d ${restHours}h` : `${days}d`;
}

/** "expires in 1d 4h" style countdown from an absolute timestamp. */
export function formatRemaining(expiresAt: number | null): string | null {
  if (!expiresAt) return null;
  const ms = expiresAt - Date.now();
  if (ms <= 0) return 'expired';
  return formatDuration(ms / 1000);
}
