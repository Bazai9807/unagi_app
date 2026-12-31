package ru.unagi.unagi_pilot

import io.flutter.embedding.android.FlutterActivity

import android.content.Intent
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    override fun onResume() {
        super.onResume()
        LauncherIcons.visit(this)
    }

    override fun onPause() {
        LauncherIcons.visit(this)
        super.onPause()
    }
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (!hasFocus) return
        val screen = window.decorView.display ?: return
        val current = screen.mode
        val best = screen.supportedModes.filter {
            it.physicalWidth == current.physicalWidth && it.physicalHeight == current.physicalHeight &&
                it.refreshRate <= 120.5f
        }.maxByOrNull { it.refreshRate } ?: return
        if (best.refreshRate < current.refreshRate) return
        val params = window.attributes
        if (params.preferredRefreshRate != best.refreshRate) {
            params.preferredRefreshRate = best.refreshRate
            window.attributes = params
        }
    }

    override fun configureFlutterEngine(engine: FlutterEngine) {
        super.configureFlutterEngine(engine)
        MethodChannel(engine.dartExecutor.binaryMessenger, "unagi/launch").setMethodCallHandler { call, result ->
            if (call.method == "session") result.success("android:$taskId")
            else result.notImplemented()
        }
        MethodChannel(engine.dartExecutor.binaryMessenger, "unagi/orders").setMethodCallHandler { call, result ->
            val service = Intent(this, OrderTracker::class.java)
            val legacy = getSharedPreferences("ru.unagi.mobile.MainActivity", MODE_PRIVATE)
            when (call.method) {
                "iconsAllowed" -> result.success(LauncherIcons.allowed(this))
                "iconConsent" -> result.success(LauncherIcons.consent(this,call.arguments == true).let { null })
                "iconPolicy" -> result.success(LauncherIcons.configure(this,call.arguments as? String).let { null })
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
