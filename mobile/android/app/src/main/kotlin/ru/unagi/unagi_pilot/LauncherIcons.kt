package ru.unagi.unagi_pilot

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import org.json.JSONObject
import java.net.URL
import javax.net.ssl.HttpsURLConnection

object LauncherIcons {
    const val JOB = 8211
    private val names = listOf("default", "sun", "night", "rose") + (1..12).map { "roll" + it.toString().padStart(2, '0') }
    private fun prefs(c: Context) = c.getSharedPreferences("launcher", Context.MODE_PRIVATE)
    fun allowed(c: Context) = prefs(c).getBoolean("allow", c.packageName == "ru.unagi.unagi_pilot")

    private fun show(c: Context, id: String) {
        val pm = c.packageManager
        val target = id.takeIf { it in names } ?: "default"
        val changes = names.sortedBy { it != target }.mapNotNull { name ->
            val alias = ComponentName(c, "ru.unagi.unagi_pilot.Launcher_" + name)
            val state = pm.getComponentEnabledSetting(alias)
            val enabled = state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED ||
                (state == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT && name == "default")
            if (enabled == (name == target)) null else alias to
                (if (enabled) PackageManager.COMPONENT_ENABLED_STATE_DISABLED else PackageManager.COMPONENT_ENABLED_STATE_ENABLED)
        }
        if (changes.isEmpty()) return
        if (Build.VERSION.SDK_INT >= 33) {
            pm.setComponentEnabledSettings(changes.map { (alias, state) ->
                PackageManager.ComponentEnabledSetting(alias, state, PackageManager.DONT_KILL_APP)
            })
        } else {
            changes.forEach { (alias, state) ->
                pm.setComponentEnabledSetting(alias, state, PackageManager.DONT_KILL_APP)
            }
        }
    }

    @Synchronized fun visit(c: Context) {
        prefs(c).edit().putLong("last", System.currentTimeMillis()).apply()
        applyPolicy(c)
    }

    @Synchronized fun configure(c: Context, json: String?) {
        val scheduler = c.getSystemService(JobScheduler::class.java)
        val data = if (json != null && allowed(c)) JSONObject(json) else null
        val key = data?.optString("key") ?: ""
        prefs(c).edit().putString("key",key).putString("policy",data?.toString()).apply()
        if (key.isEmpty()) {
            scheduler.cancel(JOB)
        } else if (scheduler.getPendingJob(JOB) == null) {
            scheduler.schedule(JobInfo.Builder(JOB,ComponentName(c,IconJob::class.java))
                .setPeriodic(3600000L).setPersisted(true).build())
        }
        applyPolicy(c)
        if (key.isNotEmpty()) IconMessaging.register(c)
    }

    @Synchronized fun consent(c: Context, value: Boolean) {
        prefs(c).edit().putBoolean("allow",value).apply()
        if (!value) configure(c,null)
    }

    @Synchronized private fun applyPolicy(c: Context) {
        val p = prefs(c)
        val policy = JSONObject(p.getString("policy",null) ?: "{}")
        val days = (System.currentTimeMillis()-p.getLong("last",System.currentTimeMillis()))/86400000L
        var icon = "default"
        val rules = policy.optJSONArray("rules")
        if (rules != null) for (i in 0 until rules.length()) {
            val r = rules.getJSONObject(i)
            if (days >= r.getInt("days")) icon = r.getString("icon")
        }
        if (!policy.isNull("override")) icon = policy.getString("override")
        show(c,if (allowed(c)) icon else "default")
    }

    fun refresh(c: Context) {
        val p = prefs(c)
        val key = p.getString("key",null) ?: return
        if (key.isEmpty() || !allowed(c)) return
        val url = URL("https://newapp.unagirolls.com/api/public/unagi/auth/icons/refresh")
        val conn = url.openConnection() as HttpsURLConnection
        try {
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 8000
            conn.readTimeout = 8000
            conn.setRequestProperty("X-Icon-Key",key)
            val status = conn.responseCode
            val data = if (status == 200) JSONObject(conn.inputStream.bufferedReader().use { it.readText() }) else null
            synchronized(this) {
                if (p.getString("key",null) != key) return
                if (status == 401) configure(c,null)
                else if (data != null) p.edit().putString("policy",data.toString()).apply()
            }
        } finally {
            conn.disconnect()
            applyPolicy(c)
        }
    }
}

class IconJob : JobService() {
    @Volatile private var worker: Thread? = null
    override fun onStartJob(params: JobParameters): Boolean {
        worker = Thread {
            try { LauncherIcons.refresh(applicationContext) }
            catch (_: Exception) { /* Use cached rules until the next run. */ }
            finally { if (worker === Thread.currentThread()) jobFinished(params,false) }
        }.also { it.start() }
        return true
    }
    override fun onStopJob(params: JobParameters): Boolean {
        worker?.interrupt()
        worker = null
        return false
    }
}
