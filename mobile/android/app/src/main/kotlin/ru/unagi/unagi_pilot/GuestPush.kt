package ru.unagi.unagi_pilot

import android.app.*
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import com.google.firebase.messaging.FirebaseMessaging
import io.flutter.plugin.common.MethodChannel
import java.net.URL
import javax.net.ssl.HttpsURLConnection
import org.json.JSONObject

object GuestPush {
    private const val base = "https://newapp.unagirolls.com/api/public/unagi/"
    private val imageUrl = Regex("https://newapp[.]unagirolls[.]com/api/public/unagi/push-image/[0-9a-f-]{36}[.]jpg")
    private val receipt = Regex("[0-9a-f-]{36}")
    private val channels = mapOf("marketing" to "Акции и предложения", "loyalty" to "Бонусы", "orders" to "Этапы заказа")
    private fun channel(kind: String) = if (kind == "orders") "order-changes" else kind
    private fun prefs(c: Context) = c.getSharedPreferences("guest_push", Context.MODE_PRIVATE)

    @Volatile var bridge: MethodChannel? = null
    fun renew() {
        android.os.Handler(android.os.Looper.getMainLooper()).post { bridge?.invokeMethod("renew",null) }
    }
    fun token(c: Context, result: MethodChannel.Result) {
        try {
            FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
                if (!task.isSuccessful) { result.success(null); return@addOnCompleteListener }
                val nm = c.getSystemService(NotificationManager::class.java)
                val options = channels.keys.associateWith {
                    nm.areNotificationsEnabled() && nm.getNotificationChannel(channel(it))?.importance != NotificationManager.IMPORTANCE_NONE
                }
                result.success(options + mapOf("token" to task.result))
            }
        } catch (_: IllegalStateException) { result.success(null) }
    }
    fun configure(c: Context, config: Map<*, *>?) {
        val p = prefs(c)
        val session = config?.get("session") as? String
        val edit = p.edit().putString("session",session)
        for (k in channels.keys) edit.putBoolean(k,config?.get(k)==true)
        edit.apply()
        val manager = c.getSystemService(NotificationManager::class.java)
        for(n in manager.activeNotifications) {
            val kind = n.notification.extras.getString("unagi.kind") ?: continue
            if (session == null || config?.get(kind) != true) manager.cancel(n.tag,n.id)
        }
    }
    @JvmStatic fun remoteOrders(c: Context) = prefs(c).getBoolean("orders",false)
    private fun permitted(c: Context, data: Map<String,String>, kind: String): Boolean {
        val p = prefs(c)
        return p.getBoolean(kind,false) && data["session"] != null && data["session"] == p.getString("session",null)
    }
    private fun connection(url: String): HttpsURLConnection {
        return (URL(url).openConnection() as HttpsURLConnection).apply {
            instanceFollowRedirects = false
            connectTimeout = 2400
            readTimeout = 3000
        }
    }
    fun receive(c: Context, data: Map<String,String>) {
        val kind = data["kind"] ?: return
        val title = channels[kind] ?: return
        val id = data["receipt"]?.takeIf { receipt.matches(it) } ?: return
        val manager = c.getSystemService(NotificationManager::class.java)
        if (!permitted(c,data,kind) || !manager.areNotificationsEnabled()) return
        val ch = channel(kind)
        manager.createNotificationChannel(NotificationChannel(ch,title,NotificationManager.IMPORTANCE_DEFAULT))
        if(manager.getNotificationChannel(ch)?.importance == NotificationManager.IMPORTANCE_NONE) return
        val launch = Intent(c,MainActivity::class.java).setAction("unagi.open."+id)
            .putExtra("unagi.receipt",id).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val open = PendingIntent.getActivity(c,id.hashCode(),launch,PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder = Notification.Builder(c,ch).setSmallIcon(R.drawable.ic_order)
            .setContentTitle(data["title"]).setContentText(data["body"]).setColor(0xfff47714.toInt())
            .setContentIntent(open).setAutoCancel(true).setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setStyle(Notification.BigTextStyle().bigText(data["body"]))
        builder.extras.putString("unagi.kind",kind)
        val image = data["image"]?.takeIf { imageUrl.matches(it) }
        if(image!=null) runCatching {
            val conn = connection(image)
            try {
                if(conn.responseCode==200 && conn.contentLength <= 1200000) {
                    val photo = conn.inputStream.use { BitmapFactory.decodeStream(it) }
                    if(photo!=null) builder.setStyle(Notification.BigPictureStyle().bigPicture(photo).setSummaryText(data["body"]))
                }
            } finally { conn.disconnect() }
        }
        if(!permitted(c,data,kind))return
        manager.notify(id,710,builder.build())
        event(c,id,"received")
    }
    private fun event(c:Context,id:String,type:String) {
        val p = c.getSharedPreferences("push_reports",0)
        synchronized(p) { if(p.getString(id,null)!="opened")p.edit().putString(id,type).apply() }
        flush(c)
    }
    fun opened(c:Context, intent:Intent?) {
        val id = intent?.getStringExtra("unagi.receipt") ?: return
        intent.removeExtra("unagi.receipt")
        if(receipt.matches(id))Thread { event(c.applicationContext,id,"opened") }.start()
    }
    @Synchronized fun flush(c:Context) {
        val reports = c.getSharedPreferences("push_reports",0)
        for ((id,type) in reports.all) {
            try {
                val conn = connection(base+"push-event")
                try {
                    conn.doOutput=true
                    conn.setRequestProperty("Content-Type","application/json")
                    conn.outputStream.use { it.write(JSONObject().put("receipt",id).put("event",type).toString().toByteArray()) }
                    if(conn.responseCode !in 200..299) return
                    if(reports.getString(id,null)==type)reports.edit().remove(id).apply()
                } finally { conn.disconnect() }
            } catch (_:Exception){return}
        }
    }
}
