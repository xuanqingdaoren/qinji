package com.qinji.outrline.tracking

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class StartTrackingArgs {
  var label: String = ""
}

@TauriPlugin
class TrackingPlugin(private val activity: Activity) : Plugin(activity) {
  @Command
  fun startTracking(invoke: Invoke) {
    val args = invoke.parseArgs(StartTrackingArgs::class.java)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val granted = ContextCompat.checkSelfPermission(
        activity,
        Manifest.permission.POST_NOTIFICATIONS,
      ) == PackageManager.PERMISSION_GRANTED
      if (!granted) {
        ActivityCompat.requestPermissions(
          activity,
          arrayOf(Manifest.permission.POST_NOTIFICATIONS),
          9101,
        )
      }
    }
    val intent = Intent(activity, TrackingService::class.java).apply {
      putExtra(TrackingService.EXTRA_LABEL, args.label)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      activity.startForegroundService(intent)
    } else {
      activity.startService(intent)
    }
    invoke.resolve(JSObject())
  }

  @Command
  fun stopTracking(invoke: Invoke) {
    activity.stopService(Intent(activity, TrackingService::class.java))
    invoke.resolve(JSObject())
  }
}
