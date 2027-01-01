package expo.modules.exportservice

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.util.Log
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ExportServiceModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ExportService")

    // Must be called while the app is foregrounded — Android forbids starting a
    // foreground service from the background without a specific exemption.
    Function("startExport") { title: String, message: String ->
      ExportForegroundService.timedOut = false
      dispatch(ExportForegroundService.ACTION_START) {
        it.putExtra(ExportForegroundService.EXTRA_TITLE, title)
        it.putExtra(ExportForegroundService.EXTRA_MESSAGE, message)
      }
    }

    // Updates the notification in place when the service is already up. Re-issuing
    // startForegroundService for each clip would work, but every one of those is a
    // restriction-checked call on Android 15 that can throw, and progress is only a
    // text change. Falling back to a real start covers the service having died.
    Function("updateExport") { message: String, progress: Int ->
      if (ExportForegroundService.updateIfRunning(message, progress)) return@Function
      if (ExportForegroundService.timedOut) return@Function

      dispatch(ExportForegroundService.ACTION_START) {
        it.putExtra(ExportForegroundService.EXTRA_MESSAGE, message)
        it.putExtra(ExportForegroundService.EXTRA_PROGRESS, progress)
      }
    }

    /** Whether the export service is actually up, so JS can tell the user if it is not. */
    Function("isServiceRunning") {
      ExportForegroundService.isRunning()
    }

    Function("showResult") { tag: String, title: String, message: String ->
      val context = appContext.reactContext ?: return@Function false
      try {
        ExportForegroundService.showResult(context, tag, title, message)
        true
      } catch (error: Exception) {
        Log.w("ExportService", "could not post the result notification", error)
        false
      }
    }

    Function("areNotificationsEnabled") {
      val context = appContext.reactContext ?: return@Function true
      ExportForegroundService.areNotificationsEnabled(context)
    }

    /** Memory Android could hand out right now, in bytes. A Double because JS has no Long. */
    Function("availableMemory") {
      val context = appContext.reactContext ?: return@Function -1.0
      val info = ActivityManager.MemoryInfo()
      (context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).getMemoryInfo(info)
      info.availMem.toDouble()
    }

    Function("stopExport") {
      dispatch(ExportForegroundService.ACTION_STOP) {}
    }

    /**
     * Whether Android will let this app keep working while it is in the background.
     *
     * A foreground service plus a wake lock is not enough on its own. Several vendors —
     * ColorOS, MIUI, One UI among them — freeze or kill backgrounded apps aggressively
     * unless the user has exempted them, which is why a long export could stop partway
     * with no error to report.
     */
    Function("isIgnoringBatteryOptimizations") {
      val context = appContext.reactContext ?: return@Function false
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return@Function true
      val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      power.isIgnoringBatteryOptimizations(context.packageName)
    }

    /**
     * Opens this app's notification settings.
     *
     * Needed because Android only ever shows the POST_NOTIFICATIONS dialog once. After
     * a denial there is no way back through a prompt, and a denied permission does not
     * merely hide a nicety — it suppresses the foreground service's own notification,
     * which is what several vendor ROMs use to decide the service is worth keeping.
     * So this screen is the only route back to a background export that survives.
     */
    Function("openNotificationSettings") {
      val context = appContext.reactContext ?: return@Function false
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
          .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
      } else {
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
          .setData(Uri.fromParts("package", context.packageName, null))
      }
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        context.startActivity(intent)
        true
      } catch (error: Exception) {
        Log.w("ExportService", "could not open notification settings", error)
        false
      }
    }

    /**
     * Opens the system screen where the user can grant the exemption.
     *
     * Deliberately the settings screen rather than REQUEST_IGNORE_BATTERY_OPTIMIZATIONS:
     * the direct request dialog is policy-restricted and gets apps flagged, while this
     * route always works and leaves the choice visibly with the user.
     */
    Function("openBatterySettings") {
      val context = appContext.reactContext ?: return@Function false
      val intent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        context.startActivity(intent)
        true
      } catch (error: Exception) {
        // Some vendor ROMs omit that screen; fall back to this app's settings page,
        // where the battery entry lives on every device that has one at all.
        try {
          val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
          fallback.data = Uri.fromParts("package", context.packageName, null)
          fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          context.startActivity(fallback)
          true
        } catch (inner: Exception) {
          false
        }
      }
    }
  }

  private fun dispatch(action: String, configure: (Intent) -> Unit) {
    val context = appContext.reactContext ?: return
    val intent = Intent(context, ExportForegroundService::class.java)
    intent.action = action
    configure(intent)

    // Android refuses a foreground start from the background, and throws rather than
    // returning an error. That must not take the export down with it: without the
    // service the export is merely fragile, but an exception here would abort it
    // outright, which is strictly worse.
    try {
      if (action == ExportForegroundService.ACTION_STOP || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
        context.startService(intent)
      } else {
        context.startForegroundService(intent)
      }
    } catch (error: Exception) {
      Log.w("ExportService", "could not $action the export service", error)
    }
  }
}
