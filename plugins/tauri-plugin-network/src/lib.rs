use tauri::{
    plugin::{Builder, TauriPlugin},
    Runtime,
};

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_network);

#[cfg(mobile)]
#[derive(serde::Deserialize)]
struct Metered {
    metered: bool,
}

/// 従量制の回線(モバイル回線やテザリング)につながっているか
#[cfg(mobile)]
#[tauri::command]
async fn is_metered<R: Runtime>(app: tauri::AppHandle<R>) -> Result<bool, String> {
    use tauri::Manager;
    let handle = app.state::<tauri::plugin::PluginHandle<R>>();
    let response: Metered = handle.run_mobile_plugin_async("isMetered", ()).await.map_err(|e| e.to_string())?;
    Ok(response.metered)
}

#[cfg(desktop)]
#[tauri::command]
fn is_metered() -> bool {
    false
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("network")
        .invoke_handler(tauri::generate_handler![is_metered])
        .setup(|_app, _api| {
            #[cfg(mobile)]
            {
                use tauri::Manager;
                #[cfg(target_os = "android")]
                let handle = _api.register_android_plugin("world.concrnt.plugin.network", "NetworkPlugin")?;
                #[cfg(target_os = "ios")]
                let handle = _api.register_ios_plugin(init_plugin_network)?;
                _app.manage(handle);
            }
            Ok(())
        })
        .build()
}
