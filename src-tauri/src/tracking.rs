use tauri::{
    plugin::{Builder as PluginBuilder, TauriPlugin},
    AppHandle, Runtime,
};

#[cfg(target_os = "android")]
use std::sync::Arc;
#[cfg(target_os = "android")]
use tauri::{plugin::PluginHandle, Manager};

#[cfg(target_os = "android")]
pub struct TrackingHandle<R: Runtime>(Arc<PluginHandle<R>>);

/// 注册 Android 端后台定位插件（仅负责前台服务保活；其他平台为空操作）。
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    PluginBuilder::new("qinji-tracking")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            {
                let handle = api
                    .register_android_plugin("com.qinji.outrline.tracking", "TrackingPlugin")
                    .map_err(|e| format!("注册后台定位服务失败：{e}"))?;
                app.manage(TrackingHandle(Arc::new(handle)));
            }
            #[cfg(not(target_os = "android"))]
            let _ = (app, api);
            Ok(())
        })
        .build()
}

#[tauri::command]
pub async fn start_tracking_bg<R: Runtime>(
    app: AppHandle<R>,
    label: Option<String>,
) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let handle = app.state::<TrackingHandle<R>>().0.clone();
        let payload = serde_json::json!({ "label": label.unwrap_or_default() });
        handle
            .run_mobile_plugin::<serde_json::Value>("startTracking", payload)
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "android"))]
    let _ = (app, label);
    Ok(())
}

#[tauri::command]
pub async fn stop_tracking_bg<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let handle = app.state::<TrackingHandle<R>>().0.clone();
        handle
            .run_mobile_plugin::<serde_json::Value>("stopTracking", ())
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "android"))]
    let _ = app;
    Ok(())
}
