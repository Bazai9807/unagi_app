package ru.unagi.unagi_pilot

import io.flutter.embedding.android.FlutterActivity

import android.content.Intent
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.view.Surface
import io.flutter.plugin.common.EventChannel
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private val sensors by lazy { getSystemService(SENSOR_SERVICE) as SensorManager }
    private var tiltSink: EventChannel.EventSink? = null
    private val tiltListener = object : SensorEventListener {
        override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
        override fun onSensorChanged(event: SensorEvent) {
            val v = event.values
            val downhill = when (window.decorView.display?.rotation) {
                Surface.ROTATION_90 -> v[1]
                Surface.ROTATION_180 -> v[0]
                Surface.ROTATION_270 -> -v[1]
                else -> -v[0]
            }
            tiltSink?.success((downhill / SensorManager.GRAVITY_EARTH).toDouble())
        }
    }

    override fun cleanUpFlutterEngine(flutterEngine: FlutterEngine) {
        GuestPush.bridge = null
        tiltSink = null
        sensors.unregisterListener(tiltListener)
        super.cleanUpFlutterEngine(flutterEngine)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        GuestPush.opened(this,intent)
    }
    override fun onResume() {
        super.onResume()
        GuestPush.opened(this,intent)
        Thread { GuestPush.flush(applicationContext) }.start()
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
        EventChannel(engine.dartExecutor.binaryMessenger, "unagi/tilt").setStreamHandler(
            object : EventChannel.StreamHandler {
                override fun onListen(arguments: Any?, events: EventChannel.EventSink) {
                    val sensor = sensors.getDefaultSensor(Sensor.TYPE_GRAVITY)
                        ?: sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
                    tiltSink = events
                    if (sensor == null || !sensors.registerListener(tiltListener, sensor, 20000)) {
                        tiltSink = null
                        events.endOfStream()
                    }
                }
                override fun onCancel(arguments: Any?) {
                    tiltSink = null
                    sensors.unregisterListener(tiltListener)
                }
            }
        )
        MethodChannel(engine.dartExecutor.binaryMessenger, "unagi/launch").setMethodCallHandler { call, result ->
            if (call.method == "session") result.success("android:$taskId")
            else result.notImplemented()
        }
        MethodChannel(engine.dartExecutor.binaryMessenger, "unagi/push").also { GuestPush.bridge = it }.setMethodCallHandler { call,result ->
            when(call.method) {
                "token" -> GuestPush.token(this,result)
                "disable" -> {
                    val key = call.arguments as String
                    val p = getSharedPreferences("guest_push",MODE_PRIVATE)
                    GuestPush.configure(this,p.all + mapOf(key to false))
                    result.success(null)
                }
                "configure" -> { GuestPush.configure(this,call.arguments as? Map<*,*>); result.success(null) }
                else -> result.notImplemented()
            }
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
