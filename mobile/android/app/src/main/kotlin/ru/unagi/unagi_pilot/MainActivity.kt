package ru.unagi.unagi_pilot

import io.flutter.embedding.android.FlutterActivity

import android.content.Intent
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(engine: FlutterEngine) {
        super.configureFlutterEngine(engine)
        MethodChannel(engine.dartExecutor.binaryMessenger, "unagi/orders").setMethodCallHandler { call, result ->
            val service = Intent(this, OrderTracker::class.java)
            val legacy = getSharedPreferences("ru.unagi.mobile.MainActivity", MODE_PRIVATE)
            when (call.method) {
                "legacy" -> result.success(legacy.getString("customerToken", null))
                "forgetLegacy" -> result.success(legacy.edit().remove("customerToken").commit())
                "stop" -> { stopService(service); result.success(null) }
                "start" -> try {
                    startForegroundService(service.putExtra("token", call.arguments as String))
                    result.success(null)
                } catch (_: IllegalStateException) {
                    result.error("background", "App is not in foreground", null)
                }
                else -> result.notImplemented()
            }
        }
    }
}