package com.qinji.outrline.image

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.os.Build
import android.util.Base64
import androidx.annotation.RequiresApi
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import kotlin.math.max
import kotlin.math.roundToInt

@InvokeArg
class HeicChunkArgs {
  var index: Int = 0
  var total: Int = 0
  var data: String = ""
}

@InvokeArg
class DecodeHeicArgs {
  var maxSize: Int = 1280
  var quality: Int = 80
}

@TauriPlugin
class ImagePlugin(private val activity: Activity) : Plugin(activity) {
  private val bufferLock = Any()
  private var uploadBuffer: ByteArrayOutputStream? = null

  @Command
  fun uploadHeicChunk(invoke: Invoke) {
    try {
      val args = invoke.parseArgs(HeicChunkArgs::class.java)
      val bytes = Base64.decode(args.data, Base64.DEFAULT)
      synchronized(bufferLock) {
        if (args.index == 0 || uploadBuffer == null) {
          uploadBuffer = ByteArrayOutputStream()
        }
        uploadBuffer?.write(bytes)
      }
      invoke.resolve(JSObject())
    } catch (error: Throwable) {
      invoke.reject(error.message ?: "图片数据读取失败")
    }
  }

  @Command
  fun decodeHeic(invoke: Invoke) {
    val args = try {
      invoke.parseArgs(DecodeHeicArgs::class.java)
    } catch (error: Throwable) {
      invoke.reject(error.message ?: "参数错误")
      return
    }
    val bytes = synchronized(bufferLock) {
      val buffer = uploadBuffer
      uploadBuffer = null
      buffer?.toByteArray()
    }
    if (bytes == null || bytes.isEmpty()) {
      invoke.reject("图片数据为空")
      return
    }
    Thread {
      try {
        val target = args.maxSize.coerceIn(256, 4096)
        val quality = args.quality.coerceIn(40, 95)
        val decoded = decodeBitmap(bytes, target)
        val scaled = scaleToMax(decoded, target)
        val output = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, quality, output)
        if (scaled !== decoded) scaled.recycle()
        decoded.recycle()
        val dataUrl =
          "data:image/jpeg;base64," + Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP)
        val result = JSObject()
        result.put("dataUrl", dataUrl)
        activity.runOnUiThread { invoke.resolve(result) }
      } catch (error: Throwable) {
        activity.runOnUiThread { invoke.reject(error.message ?: "HEIC 解码失败") }
      }
    }.start()
  }

  private fun decodeBitmap(bytes: ByteArray, target: Int): Bitmap {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      return decodeWithImageDecoder(bytes, target)
    }
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    val maxDim = max(bounds.outWidth, bounds.outHeight)
    if (maxDim <= 0) throw IllegalArgumentException("HEIC 解码失败")
    val options = BitmapFactory.Options().apply {
      inSampleSize = sampleSizeFor(maxDim, target)
      inPreferredConfig = Bitmap.Config.ARGB_8888
    }
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
      ?: throw IllegalArgumentException("HEIC 解码失败")
  }

  @RequiresApi(Build.VERSION_CODES.P)
  private fun decodeWithImageDecoder(bytes: ByteArray, target: Int): Bitmap {
    val source = ImageDecoder.createSource(ByteBuffer.wrap(bytes))
    return ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
      decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE)
      val maxDim = max(info.size.width, info.size.height)
      val sample = sampleSizeFor(maxDim, target)
      if (sample > 1) decoder.setTargetSampleSize(sample)
    }
  }

  private fun sampleSizeFor(maxDim: Int, target: Int): Int {
    var sample = 1
    while (maxDim / (sample * 2) >= target) sample *= 2
    return sample
  }

  private fun scaleToMax(bitmap: Bitmap, target: Int): Bitmap {
    val maxDim = max(bitmap.width, bitmap.height)
    if (maxDim <= target) return bitmap
    val scale = target.toFloat() / maxDim
    val width = max(1, (bitmap.width * scale).roundToInt())
    val height = max(1, (bitmap.height * scale).roundToInt())
    return Bitmap.createScaledBitmap(bitmap, width, height, true)
  }
}
