package ai.hkyazilim.arkaplan

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

/** Yanıt yazılırken uygulamadan çıkılırsa bağlantı kopmasın diye çalışır; yanıt bitince ya da uygulamaya dönünce durur. */
class YanitServisi : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // Durdurma isteği servis açılmadan gelse bile Android önce startForeground çağrısını bekler
    try {
      ServiceCompat.startForeground(
        this, SERVIS_ID, bildirim(this, SESSIZ, "Mihenk yanıtınızı hazırlıyor", null, true),
        if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0,
      )
    } catch (e: Exception) {
      stopSelf()
      return START_NOT_STICKY
    }
    calisan = this
    if (!istenen) kapat()
    sayac.postDelayed({ kapat() }, AZAMI_MS)
    return START_NOT_STICKY
  }

  override fun onTimeout(startId: Int, fgsType: Int) = kapat()

  override fun onDestroy() {
    sayac.removeCallbacksAndMessages(null)
    if (calisan === this) calisan = null
    super.onDestroy()
  }

  fun kapat() {
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  private val sayac = Handler(Looper.getMainLooper())

  companion object {
    const val SESSIZ = "yanit-suruyor"
    const val HAZIR = "yanit-hazir"
    const val SERVIS_ID = 7101
    const val HAZIR_ID = 7102
    private const val AZAMI_MS = 6 * 60_000L

    @Volatile var istenen = false
    @Volatile var calisan: YanitServisi? = null

    fun kanallar(c: Context) {
      if (Build.VERSION.SDK_INT < 26) return
      val m = c.getSystemService(NotificationManager::class.java)
      m.createNotificationChannel(NotificationChannel(SESSIZ, "Yanıt hazırlanıyor", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
      m.createNotificationChannel(NotificationChannel(HAZIR, "Yanıt hazır", NotificationManager.IMPORTANCE_HIGH))
    }

    fun bildirim(c: Context, kanal: String, baslik: String, metin: String?, surekli: Boolean): Notification {
      kanallar(c)
      val ac = c.packageManager.getLaunchIntentForPackage(c.packageName)?.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
      val b = NotificationCompat.Builder(c, kanal)
        .setSmallIcon(R.drawable.arkaplan_simge)
        .setColor(0xFFE30613.toInt())
        .setContentTitle(baslik)
        .setOngoing(surekli)
        .setAutoCancel(!surekli)
        .setPriority(if (surekli) NotificationCompat.PRIORITY_LOW else NotificationCompat.PRIORITY_HIGH)
      if (metin != null) b.setContentText(metin)
      if (surekli) b.setProgress(0, 0, true)
      if (ac != null) b.setContentIntent(PendingIntent.getActivity(c, 0, ac, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
      return b.build()
    }
  }
}
