package ru.unagi.unagi_pilot

import android.content.Context
import android.util.Log
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONObject
import java.net.URL
import javax.net.ssl.HttpsURLConnection

class IconMessaging : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        GuestPush.renew()
        upload(this,token)
    }
    override fun onMessageReceived(message: RemoteMessage) {
        if (message.data["type"] != "icon_refresh") {
            try { GuestPush.receive(this,message.data) } catch (_: Exception) { Log.w("UnagiPush","Delivery deferred") }
            return
        }
        if (!LauncherIcons.allowed(this)) return
        try {
            LauncherIcons.refresh(this)
            Log.i("UnagiIcons","FCM refresh completed")
        } catch (_: Exception) { Log.w("UnagiIcons","Refresh deferred") }
    }

    companion object {
        fun register(context: Context) {
            val app = context.applicationContext
            try {
                FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
                    Thread { upload(app,token) }.start()
                }.addOnFailureListener { Log.w("UnagiIcons","FCM registration failed") }
            } catch (_: IllegalStateException) { Log.w("UnagiIcons","Firebase not configured") }
        }
        private fun upload(c: Context, token: String) {
            val key = c.getSharedPreferences("launcher",Context.MODE_PRIVATE).getString("key",null)
            if (key.isNullOrEmpty() || !LauncherIcons.allowed(c)) return
            try {
                val conn = URL("https://newapp.unagirolls.com/api/public/unagi/auth/icons/device").openConnection() as HttpsURLConnection
                try {
                    conn.connectTimeout = 5000
                    conn.readTimeout = 5000
                    conn.instanceFollowRedirects = false
                    conn.doOutput = true
                    conn.setRequestProperty("Content-Type","application/json")
                    conn.setRequestProperty("X-Icon-Key", key)
                    conn.outputStream.use { it.write(JSONObject().put("token",token).toString().toByteArray()) }
                    Log.i("UnagiIcons","Registration status " + conn.responseCode)
                } finally { conn.disconnect() }
            } catch (_: Exception) { Log.w("UnagiIcons","Registration deferred") }
        }
    }
}
