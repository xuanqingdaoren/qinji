package com.qinji.outrline

import android.content.Intent
import android.os.Bundle
import androidx.activity.enableEdgeToEdge
import com.qinji.outrline.tracking.TrackingService

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  override fun onDestroy() {
    if (isFinishing) {
      stopService(Intent(this, TrackingService::class.java))
    }
    super.onDestroy()
  }
}
