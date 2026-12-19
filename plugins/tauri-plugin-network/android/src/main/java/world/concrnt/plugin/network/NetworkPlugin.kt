package world.concrnt.plugin.network

import android.app.Activity
import android.content.Context
import android.net.ConnectivityManager
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@TauriPlugin
class NetworkPlugin(private val activity: Activity) : Plugin(activity) {
    @Command
    fun isMetered(invoke: Invoke) {
        val manager = activity.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        invoke.resolve(JSObject().apply { put("metered", manager.isActiveNetworkMetered) })
    }
}
