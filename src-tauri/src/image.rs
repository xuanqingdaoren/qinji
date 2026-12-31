use tauri::{
    plugin::{Builder as PluginBuilder, TauriPlugin},
    AppHandle, Runtime,
};

#[cfg(target_os = "android")]
use std::sync::Arc;
#[cfg(target_os = "android")]
use tauri::{plugin::PluginHandle, Manager};

#[cfg(target_os = "android")]
pub struct ImageHandle<R: Runtime>(Arc<PluginHandle<R>>);

/// 注册 Android 原生 HEIC 解码插件，避免大图在前端 WASM 中解码卡顿。
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    PluginBuilder::new("qinji-image")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            {
                let handle = api
                    .register_android_plugin("com.qinji.outrline.image", "ImagePlugin")
                    .map_err(|e| format!("注册图片解码插件失败：{e}"))?;
                app.manage(ImageHandle(Arc::new(handle)));
            }
            #[cfg(not(target_os = "android"))]
            let _ = (app, api);
            Ok(())
        })
        .build()
}

#[tauri::command]
pub async fn upload_heic_chunk<R: Runtime>(
    app: AppHandle<R>,
    index: u32,
    total: u32,
    data: String,
) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let handle = app.state::<ImageHandle<R>>().0.clone();
        let payload = serde_json::json!({
            "index": index,
            "total": total,
            "data": data,
        });
        handle
            .run_mobile_plugin::<serde_json::Value>("uploadHeicChunk", payload)
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "android"))]
    let _ = (app, index, total, data);
    Ok(())
}

#[tauri::command]
pub async fn read_heic_time<R: Runtime>(app: AppHandle<R>) -> Result<serde_json::Value, String> {
    #[cfg(target_os = "android")]
    {
        let handle = app.state::<ImageHandle<R>>().0.clone();
        handle
            .run_mobile_plugin::<serde_json::Value>("readHeicTime", serde_json::json!({}))
            .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Err("当前平台不支持原生时间读取".into())
    }
}

#[tauri::command]
pub async fn decode_heic_native<R: Runtime>(
    app: AppHandle<R>,
    max_size: u32,
    quality: u32,
) -> Result<serde_json::Value, String> {
    #[cfg(target_os = "android")]
    {
        let handle = app.state::<ImageHandle<R>>().0.clone();
        let payload = serde_json::json!({
            "maxSize": max_size,
            "quality": quality,
        });
        handle
            .run_mobile_plugin::<serde_json::Value>("decodeHeic", payload)
            .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, max_size, quality);
        Err("当前平台不支持原生 HEIC 解码".into())
    }
}
