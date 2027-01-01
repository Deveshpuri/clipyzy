import { requireOptionalNativeModule } from 'expo-modules-core';
import { PermissionsAndroid, Platform } from 'react-native';

type ExportServiceNativeModule = {
  startExport(title: string, message: string): void;
  updateExport(message: string, progress: number): void;
  stopExport(): void;
  isServiceRunning(): boolean;
  isIgnoringBatteryOptimizations(): boolean;
  openBatterySettings(): boolean;
  openNotificationSettings(): boolean;
  showResult(tag: string, title: string, message: string): boolean;
  areNotificationsEnabled(): boolean;
  availableMemory(): number;
};

/**
 * Optional so a JS bundle running against a build without the native module (or on
 * web) degrades to a normal foreground-only export instead of crashing.
 */
const native = requireOptionalNativeModule<ExportServiceNativeModule>('ExportService');

let permissionAsked = false;

/** Free memory in bytes, or null when it can't be read. */
export function availableMemory(): number | null {
  try {
    const bytes = native?.availableMemory() ?? -1;
    return bytes >= 0 ? bytes : null;
  } catch {
    return null;
  }
}

/** False when Android would hide the notifications: permission, app switch or channel. */
export function areNotificationsEnabled(): boolean {
  if (Platform.OS !== 'android') return true;
  try {
    return native?.areNotificationsEnabled() ?? true;
  } catch {
    return true;
  }
}

/**
 * Prompts only if nothing has asked since launch. For paths with no screen of their own
 * (resume on launch, retry), so they never stack a second dialog on a fresh refusal.
 */
export async function ensureNotificationPermission(): Promise<boolean> {
  return permissionAsked ? areNotificationsEnabled() : requestNotificationPermission();
}

/** Posts a "finished"/"failed" notification that outlives the progress one. */
export function showExportResult(tag: string, title: string, message: string): void {
  try {
    native?.showResult(tag, title, message);
  } catch {
    // A notification must never turn a finished split into a failed one.
  }
}

/**
 * Asks for the notification permission Android 13+ requires, and reports whether
 * notifications will actually show.
 *
 * The answer matters beyond cosmetics. A denial cannot be re-prompted — Android only
 * shows the dialog once — and while the foreground service still starts without it,
 * several vendor ROMs treat a service with no visible notification as fair game and
 * kill it. So a caller that wants the export to survive backgrounding needs to know,
 * and needs to be able to say so.
 */
export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  // Below 13 there is no prompt, but the user can still have switched notifications off.
  if (Number(Platform.Version) < 33) return areNotificationsEnabled();
  permissionAsked = true;
  try {
    const result = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
    );
    return result === PermissionsAndroid.RESULTS.GRANTED && areNotificationsEnabled();
  } catch {
    return false;
  }
}

/** Whether the export foreground service is actually up right now. */
export function isServiceRunning(): boolean {
  if (Platform.OS !== 'android') return false;
  try {
    return native?.isServiceRunning() ?? false;
  } catch {
    return false;
  }
}

export function startExport(title: string, message: string): void {
  native?.startExport(title, message);
}

export function updateExport(message: string, progress: number): void {
  native?.updateExport(message, progress);
}

export function stopExport(): void {
  native?.stopExport();
}

/**
 * How many pieces of work currently need the service alive.
 *
 * There is one service and one notification, but two things now want it: on-device
 * exports and server uploads. Without counting, whichever finished first called
 * stopExport and pulled the foreground service out from under the other — which on
 * Android means the survivor gets frozen the next time the app is backgrounded, the
 * exact failure the service exists to prevent.
 */
let holders = 0;

/** Starts the service if nothing else already has it. The first caller names it. */
export function acquireService(title: string, message: string): void {
  holders += 1;
  if (holders === 1) startExport(title, message);
}

/** Stops the service only once nothing else still needs it. */
export function releaseService(): void {
  holders = Math.max(0, holders - 1);
  if (holders === 0) stopExport();
}

/**
 * Whether Android will let this app keep working in the background.
 *
 * The foreground service and wake lock are necessary but not sufficient: vendor battery
 * managers (ColorOS, MIUI, One UI) freeze backgrounded apps unless they are exempted,
 * which is what makes a long export stop partway through with nothing to show for it.
 *
 * Returns true when the question doesn't apply — iOS, web, or a build without the
 * native module — so callers never nag on a platform that has no such setting.
 */
export function isIgnoringBatteryOptimizations(): boolean {
  if (Platform.OS !== 'android') return true;
  try {
    return native?.isIgnoringBatteryOptimizations() ?? true;
  } catch {
    return true;
  }
}

/**
 * Opens this app's notification settings — the only way back after a denial, since
 * Android shows the permission dialog once and never again.
 */
export function openNotificationSettings(): boolean {
  if (Platform.OS !== 'android') return false;
  try {
    return native?.openNotificationSettings() ?? false;
  } catch {
    return false;
  }
}

/** Opens the system screen where the exemption can be granted. */
export function openBatterySettings(): boolean {
  if (Platform.OS !== 'android') return false;
  try {
    return native?.openBatterySettings() ?? false;
  } catch {
    return false;
  }
}
