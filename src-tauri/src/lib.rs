mod commands;
mod db;
mod eggs;
mod error;
mod gpxio;
mod image;
mod models;
mod track;
mod tracking;

use std::sync::Mutex;

use tauri::Manager;

use db::Database;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_geolocation::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(image::init())
        .plugin(tracking::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("无法获取应用数据目录：{e}"))?;
            std::fs::create_dir_all(&data_dir)?;
            let database = Database::open(&data_dir.join("qinji.db"))?;
            app.manage(Mutex::new(database));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::create_track,
            commands::append_points,
            commands::pause_track,
            commands::resume_track,
            commands::finish_track,
            commands::discard_track,
            commands::get_active_track,
            commands::list_tracks,
            commands::get_track,
            commands::set_route_geometry,
            commands::list_annotations,
            commands::add_annotation,
            commands::delete_annotation,
            commands::delete_track,
            commands::rename_track,
            commands::update_note,
            commands::import_gpx_file,
            commands::import_gpx_text,
            commands::export_gpx_text,
            commands::get_eggs,
            commands::save_gpx_file,
            commands::save_gpx_to_documents,
            commands::save_poster,
            commands::get_stats,
            image::upload_heic_chunk,
            image::read_heic_time,
            image::decode_heic_native,
            tracking::start_tracking_bg,
            tracking::stop_tracking_bg,
        ])
        .run(tauri::generate_context!())
        .expect("运行秦迹时发生错误");
}
