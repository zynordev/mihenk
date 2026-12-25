package ai.hkyazilim.arkaplan

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ArkaPlanModule : Module() {
  private val c: Context? get() = appContext.reactContext?.applicationContext
  private val ana = Handler(Looper.getMainLooper())

  override fun definition() = ModuleDefinition {
    Name("ArkaPlan")

    /** Uygulama arka plana geçerken çağrılır; açılamazsa sessizce vazgeçer. */
    Function("tut") {
      val x = c ?: return@Function false
      YanitServisi.istenen = true
      try {
        ContextCompat.startForegroundService(x, Intent(x, YanitServisi::class.java))
        true
      } catch (e: Exception) {
        YanitServisi.istenen = false
        false
      }
    }

    Function("birak") { birak() }

    Function("bildir") { baslik: String, metin: String ->
      val x = c
      if (x != null) {
        try {
          NotificationManagerCompat.from(x).notify(YanitServisi.HAZIR_ID, YanitServisi.bildirim(x, YanitServisi.HAZIR, baslik, metin, false))
        } catch (e: SecurityException) { /* bildirim izni yok */ }
      }
    }

    Function("temizle") { c?.let { NotificationManagerCompat.from(it).cancel(YanitServisi.HAZIR_ID) } }

    /** Android'de izin JS tarafında (PermissionsAndroid) istenir */
    AsyncFunction("izinIste") { c?.let { NotificationManagerCompat.from(it).areNotificationsEnabled() } ?: false }
  }

  private fun birak() {
    YanitServisi.istenen = false
    ana.post { YanitServisi.calisan?.kapat() }
  }
}
