package expo.modules.exportservice

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log

/**
 * Keeps the app process alive and the CPU awake while FFmpeg exports clips, so an
 * export survives the user switching apps, locking the screen, or swiping the app
 * away from recents. Without a foreground service Android freezes the background
 * process, which stalls the JS loop that drives each successive cut.
 */
class ExportForegroundService : Service() {
  companion object {
    const val ACTION_START = "expo.modules.exportservice.START"
    const val ACTION_STOP = "expo.modules.exportservice.STOP"
    const val EXTRA_TITLE = "title"
    const val EXTRA_MESSAGE = "message"
    const val EXTRA_PROGRESS = "progress"

    private const val TAG = "ExportService"
    // A channel's importance is fixed the moment it is created, so changing it needs a new
    // id. The old IMPORTANCE_LOW channel is deleted: several vendor ROMs tuck "silent"
    // notifications out of sight, status bar icon included.
    private const val OLD_CHANNEL_ID = "video_export"
    private const val CHANNEL_ID = "video_export_progress"
    private const val RESULT_CHANNEL_ID = "video_export_result"
    private const val NOTIFICATION_ID = 8321
    private const val RESULT_NOTIFICATION_ID = 8322

    /** Safety cap so a crashed export can never pin the CPU awake indefinitely. */
    private const val WAKE_LOCK_TIMEOUT_MS = 3L * 60L * 60L * 1000L

    /**
     * Set while the service is foregrounded.
     *
     * Progress updates check this so they can refresh the notification directly rather
     * than re-issuing startForegroundService for every clip. On Android 15 each such
     * start is a restriction-checked call that can throw, and there is no reason to
     * take that risk dozens of times for what is only a text change.
     */
    @Volatile
    private var instance: ExportForegroundService? = null

    fun isRunning(): Boolean = instance != null

    /**
     * Set when Android has used up the service's time budget (Android 15+). Progress updates
     * must not restart the service after that; only a fresh start from the app clears it.
     */
    @Volatile
    var timedOut = false

    /** Whether a progress notification would actually be visible to the user. */
    fun areNotificationsEnabled(context: Context): Boolean {
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (!manager.areNotificationsEnabled()) return false
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true
      val channel = manager.getNotificationChannel(CHANNEL_ID) ?: return true
      return channel.importance != NotificationManager.IMPORTANCE_NONE
    }

    /**
     * Posts the "finished" or "failed" notification. It has its own id and channel, so it
     * stays after the service and its progress notification are gone. The tag keeps one
     * job's result from replacing another's.
     */
    fun showResult(context: Context, tag: String, title: String, message: String) {
      createChannels(context)
      val builder = newBuilder(context, RESULT_CHANNEL_ID)
        .setContentTitle(title)
        .setContentText(message)
        .setStyle(Notification.BigTextStyle().bigText(message))
        .setSmallIcon(android.R.drawable.stat_sys_download_done)
        .setAutoCancel(true)
      launchAppIntent(context)?.let { builder.setContentIntent(it) }
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      manager.notify(tag, RESULT_NOTIFICATION_ID, builder.build())
    }

    private fun newBuilder(context: Context, channelId: String): Notification.Builder =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(context, channelId)
      } else {
        @Suppress("DEPRECATION")
        Notification.Builder(context)
      }

    /** Tapping a notification returns to the app rather than launching a second task. */
    private fun launchAppIntent(context: Context): PendingIntent? {
      val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
      launchIntent.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
      return PendingIntent.getActivity(
        context,
        0,
        launchIntent,
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
      )
    }

    private fun createChannels(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      manager.deleteNotificationChannel(OLD_CHANNEL_ID)

      val progress = NotificationChannel(CHANNEL_ID, "Splitting progress", NotificationManager.IMPORTANCE_DEFAULT).apply {
        description = "Progress while clips are being split"
        setSound(null, null)
        enableVibration(false)
      }
      val result = NotificationChannel(RESULT_CHANNEL_ID, "Split finished", NotificationManager.IMPORTANCE_DEFAULT).apply {
        description = "Tells you when a split has finished or failed"
      }
      manager.createNotificationChannels(listOf(progress, result))
    }

    /**
     * Refreshes the progress notification if the service is up, and reports whether it
     * did. A false answer means the caller must start the service properly instead.
     */
    fun updateIfRunning(message: String, progress: Int): Boolean {
      val service = instance ?: return false
      return try {
        service.updateNotification(message, progress)
        true
      } catch (error: Exception) {
        Log.w(TAG, "notification update failed", error)
        false
      }
    }
  }

  private var wakeLock: PowerManager.WakeLock? = null
  private var currentTitle = "Exporting clips"

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      shutdown(startId)
      return START_NOT_STICKY
    }

    intent?.getStringExtra(EXTRA_TITLE)?.let { currentTitle = it }
    val message = intent?.getStringExtra(EXTRA_MESSAGE).orEmpty()
    val progress = intent?.getIntExtra(EXTRA_PROGRESS, -1) ?: -1

    createChannels(this)
    try {
      startForegroundCompat(buildNotification(currentTitle, message, progress))
    } catch (error: Exception) {
      // Refused (started from the background, or the daily time budget is spent). An
      // uncaught throw here kills the app, and the split with it.
      Log.w(TAG, "could not enter the foreground", error)
      stopSelf(startId)
      return START_NOT_STICKY
    }
    instance = this
    acquireWakeLock()

    // Not sticky: if the system kills us mid-export there is no JS state left to
    // resume from, so silently restarting an empty service would be misleading.
    return START_NOT_STICKY
  }

  /**
   * Android 15 gives a timed foreground service a budget and calls this when it runs
   * out. Returning without stopping earns a ForegroundServiceDidNotStopInTimeException
   * and the app is killed outright — so stop cleanly instead and let the export fail
   * as an export rather than as a crash.
   */
  override fun onTimeout(startId: Int) {
    Log.w(TAG, "foreground service timed out; stopping")
    handleTimeout()
  }

  override fun onTimeout(startId: Int, fgsType: Int) {
    Log.w(TAG, "foreground service timed out (type=$fgsType); stopping")
    handleTimeout()
  }

  /**
   * The task being swiped away must not take the export with it — that is the whole
   * reason this service exists — so this deliberately does not stop the service.
   * Declared only to override the default, which is easy to reintroduce by accident.
   */
  override fun onTaskRemoved(rootIntent: Intent?) {
    Log.i(TAG, "task removed; export continues")
  }

  override fun onDestroy() {
    if (instance === this) instance = null
    releaseWakeLock()
    super.onDestroy()
  }

  private fun handleTimeout() {
    timedOut = true
    shutdown(null)
    showResult(
      this,
      "timeout",
      "Android paused background splitting",
      "Open the app to let the split finish."
    )
  }

  /** With a start id, a start that arrived after this stop keeps the service alive. */
  private fun shutdown(startId: Int?) {
    if (instance === this) instance = null
    releaseWakeLock()
    stopForegroundCompat()
    if (startId == null) stopSelf() else stopSelf(startId)
  }

  private fun startForegroundCompat(notification: Notification) {
    // mediaProcessing is Android 15's type for transcoding media at the user's
    // request. On 14 and below it does not exist, and dataSync is the closest fit.
    val type = if (Build.VERSION.SDK_INT >= 35) {
      ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROCESSING
    } else {
      ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, type)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  @Suppress("DEPRECATION")
  private fun stopForegroundCompat() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      stopForeground(STOP_FOREGROUND_REMOVE)
    } else {
      stopForeground(true)
    }
  }

  /** Refreshes the existing notification in place, without touching service state. */
  private fun updateNotification(message: String, progress: Int) {
    // The wake lock carries a safety timeout; real progress is proof the split is alive.
    acquireWakeLock()
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.notify(NOTIFICATION_ID, buildNotification(currentTitle, message, progress))
  }

  private fun buildNotification(title: String, message: String, progress: Int): Notification {
    val builder = newBuilder(this, CHANNEL_ID)

    builder
      .setContentTitle(title)
      .setContentText(message)
      .setSmallIcon(android.R.drawable.stat_sys_download)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setCategory(Notification.CATEGORY_PROGRESS)

    // Without this, Android 12+ holds a foreground service's notification back for ten
    // seconds, and a split that finishes sooner never shows one at all.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
    }

    launchAppIntent(this)?.let { builder.setContentIntent(it) }

    if (progress in 0..100) {
      builder.setProgress(100, progress, false)
    } else {
      builder.setProgress(0, 0, true)
    }

    return builder.build()
  }

  private fun acquireWakeLock() {
    if (wakeLock?.isHeld == true) return
    val powerManager = getSystemService(Context.POWER_SERVICE) as PowerManager
    wakeLock = powerManager
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ExportService::ffmpeg")
      .also {
        it.setReferenceCounted(false)
        it.acquire(WAKE_LOCK_TIMEOUT_MS)
      }
  }

  private fun releaseWakeLock() {
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
  }
}
