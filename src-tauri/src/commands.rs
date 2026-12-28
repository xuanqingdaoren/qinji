use std::path::PathBuf;
use std::sync::Mutex;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chrono::{Local, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

use crate::db::{last_point, load_points, next_seq, Database};
use crate::eggs::{is_valid_activity, pick_egg};
use crate::error::{AppError, AppResult};
use crate::gpxio;
use crate::models::{
    ActivityStats, GlobalStats, Track, TrackAnnotation, TrackPoint, TrackSnapshot, TrackSummary,
};
use crate::track::{clean_incoming, compute, Computed};

type DbState<'a> = State<'a, Mutex<Database>>;

fn lock<'a>(db: &'a DbState<'_>) -> AppResult<std::sync::MutexGuard<'a, Database>> {
    db.lock()
        .map_err(|_| AppError::App("数据库繁忙，请稍后再试".into()))
}

fn activity_label(activity: &str) -> &'static str {
    match activity {
        "bike" => "骑行",
        "moto" => "摩旅",
        "drive" => "驾车",
        _ => "散步",
    }
}

fn sanitize_filename(value: &str) -> String {
    let cleaned: String = value
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '-',
            c if c.is_control() => '-',
            c => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').trim();
    if trimmed.is_empty() {
        "轨迹".to_string()
    } else {
        trimmed.chars().take(60).collect()
    }
}

fn truncate_chars(value: &str, limit: usize) -> String {
    value.trim().chars().take(limit).collect()
}

fn summary_by_id(conn: &Connection, id: &str) -> AppResult<TrackSummary> {
    let sql = format!(
        "SELECT {} FROM tracks WHERE id = ?1",
        TrackSummary::COLUMNS
    );
    conn.query_row(&sql, [id], TrackSummary::from_row)
        .optional()?
        .ok_or_else(|| AppError::App("轨迹不存在或已被删除".into()))
}

fn snapshot(meta: &TrackSummary, computed: &Computed, last: Option<TrackPoint>) -> TrackSnapshot {
    TrackSnapshot {
        id: meta.id.clone(),
        started_at: meta.started_at,
        distance_m: computed.distance_m,
        duration_s: computed.duration_s,
        moving_duration_s: computed.moving_duration_s,
        avg_speed: computed.avg_speed,
        max_speed: computed.max_speed,
        elevation_gain: computed.elevation_gain,
        point_count: computed.point_count,
        paused_ms: meta.paused_ms,
        paused_at: meta.paused_at,
        last_point: last,
    }
}

/// 从数据库中的点重新计算统计值并写回，保证实时数据与最终数据一致。
fn recompute(conn: &Connection, id: &str, ended_at: Option<i64>) -> AppResult<TrackSnapshot> {
    let meta = summary_by_id(conn, id)?;
    let points = load_points(conn, id)?;
    let now = Utc::now().timestamp_millis();
    let finish = ended_at.or(meta.ended_at).unwrap_or(now);
    let extra_pause = meta
        .paused_at
        .map(|paused| (finish - paused).max(0))
        .unwrap_or(0);
    let paused_ms = meta.paused_ms + extra_pause;
    let computed = compute(&points, meta.started_at, finish, paused_ms);

    conn.execute(
        "UPDATE tracks SET distance_m = ?2, duration_s = ?3, moving_duration_s = ?4, avg_speed = ?5,
         max_speed = ?6, elevation_gain = ?7, point_count = ?8 WHERE id = ?1",
        params![
            id,
            computed.distance_m,
            computed.duration_s,
            computed.moving_duration_s,
            computed.avg_speed,
            computed.max_speed,
            computed.elevation_gain,
            computed.point_count
        ],
    )?;

    let updated = summary_by_id(conn, id)?;
    let last = last_point(conn, id)?;
    Ok(snapshot(&updated, &computed, last))
}

fn insert_points(
    conn: &Connection,
    track_id: &str,
    start_seq: i64,
    points: &[TrackPoint],
) -> AppResult<()> {
    if points.is_empty() {
        return Ok(());
    }
    let tx = conn.unchecked_transaction()?;
    {
        let mut stmt = tx.prepare(
            "INSERT INTO points (track_id, seq, lat, lon, ele, ts, speed, accuracy)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        )?;
        for (index, point) in points.iter().enumerate() {
            stmt.execute(params![
                track_id,
                start_seq + index as i64,
                point.lat,
                point.lon,
                point.ele,
                point.ts,
                point.speed,
                point.accuracy
            ])?;
        }
    }
    tx.commit()?;
    Ok(())
}

fn build_track(conn: &Connection, id: &str) -> AppResult<Track> {
    let meta = summary_by_id(conn, id)?;
    let points = load_points(conn, id)?;
    let route_geometry: Option<String> = conn
        .query_row(
            "SELECT route_geometry FROM tracks WHERE id = ?1",
            [id],
            |row| row.get(0),
        )
        .optional()?
        .flatten();
    Ok(Track {
        meta,
        points,
        route_geometry,
    })
}

fn downsample(points: &[TrackPoint], max: usize) -> Vec<[f64; 2]> {
    if points.is_empty() {
        return Vec::new();
    }
    if points.len() <= max {
        return points.iter().map(|point| [point.lat, point.lon]).collect();
    }
    let mut result = Vec::with_capacity(max);
    for index in 0..max {
        let position = index as f64 * (points.len() - 1) as f64 / (max - 1) as f64;
        let point = &points[position.round() as usize];
        result.push([point.lat, point.lon]);
    }
    result
}

#[tauri::command]
pub fn create_track(db: DbState<'_>, activity: String, name: Option<String>) -> AppResult<TrackSummary> {
    let database = lock(&db)?;
    let activity = if is_valid_activity(&activity) {
        activity
    } else {
        "walk".to_string()
    };
    let now = Utc::now().timestamp_millis();
    let id = Uuid::new_v4().to_string();
    let generated = format!(
        "{} {}",
        Local::now().format("%m月%d日"),
        activity_label(&activity)
    );
    let name = name
        .map(|value| truncate_chars(&value, 60))
        .filter(|value| !value.is_empty())
        .unwrap_or(generated);

    database.conn.execute(
        "INSERT INTO tracks (id, name, activity, started_at, ended_at, created_at, paused_ms)
         VALUES (?1, ?2, ?3, ?4, NULL, ?4, 0)",
        params![id, name, activity, now],
    )?;
    summary_by_id(&database.conn, &id)
}

#[tauri::command]
pub fn append_points(
    db: DbState<'_>,
    id: String,
    points: Vec<TrackPoint>,
) -> AppResult<TrackSnapshot> {
    let database = lock(&db)?;
    let meta = summary_by_id(&database.conn, &id)?;
    if meta.ended_at.is_some() {
        return Err(AppError::App("这段轨迹已经结束".into()));
    }
    let last = last_point(&database.conn, &id)?;
    let cleaned = clean_incoming(last.as_ref(), points, &meta.activity);
    if !cleaned.is_empty() {
        let start_seq = next_seq(&database.conn, &id)?;
        insert_points(&database.conn, &id, start_seq, &cleaned)?;
    }
    recompute(&database.conn, &id, None)
}

#[tauri::command]
pub fn pause_track(db: DbState<'_>, id: String) -> AppResult<TrackSnapshot> {
    let database = lock(&db)?;
    let now = Utc::now().timestamp_millis();
    database.conn.execute(
        "UPDATE tracks SET paused_at = ?2 WHERE id = ?1 AND ended_at IS NULL AND paused_at IS NULL",
        params![id, now],
    )?;
    recompute(&database.conn, &id, None)
}

#[tauri::command]
pub fn resume_track(db: DbState<'_>, id: String) -> AppResult<TrackSnapshot> {
    let database = lock(&db)?;
    let now = Utc::now().timestamp_millis();
    database.conn.execute(
        "UPDATE tracks SET paused_ms = paused_ms + MAX(0, ?2 - paused_at), paused_at = NULL
         WHERE id = ?1 AND paused_at IS NOT NULL",
        params![id, now],
    )?;
    recompute(&database.conn, &id, None)
}

#[tauri::command]
pub fn finish_track(db: DbState<'_>, id: String) -> AppResult<TrackSummary> {
    let database = lock(&db)?;
    let meta = summary_by_id(&database.conn, &id)?;
    if meta.ended_at.is_none() {
        let now = Utc::now().timestamp_millis();
        database.conn.execute(
            "UPDATE tracks SET ended_at = ?2,
             paused_ms = paused_ms + CASE WHEN paused_at IS NULL THEN 0 ELSE MAX(0, ?2 - paused_at) END,
             paused_at = NULL WHERE id = ?1",
            params![id, now],
        )?;
        recompute(&database.conn, &id, Some(now))?;
    }
    let updated = summary_by_id(&database.conn, &id)?;
    if updated.egg_id.is_none() {
        if let Some(egg) = pick_egg(&updated.id, &updated.activity, updated.distance_m) {
            database
                .conn
                .execute("UPDATE tracks SET egg_id = ?2 WHERE id = ?1", params![id, egg.id])?;
        }
    }
    summary_by_id(&database.conn, &id)
}

#[tauri::command]
pub fn discard_track(db: DbState<'_>, id: String) -> AppResult<()> {
    let database = lock(&db)?;
    let tx = database.conn.unchecked_transaction()?;
    tx.execute("DELETE FROM points WHERE track_id = ?1", [&id])?;
    tx.execute("DELETE FROM annotations WHERE track_id = ?1", [&id])?;
    tx.execute("DELETE FROM tracks WHERE id = ?1", [&id])?;
    tx.commit()?;
    Ok(())
}

#[tauri::command]
pub fn get_active_track(db: DbState<'_>) -> AppResult<Option<Track>> {
    let database = lock(&db)?;
    let id: Option<String> = database
        .conn
        .query_row(
            "SELECT id FROM tracks WHERE ended_at IS NULL ORDER BY started_at DESC LIMIT 1",
            [],
            |row| row.get(0),
        )
        .optional()?;
    match id {
        Some(track_id) => {
            let track = build_track(&database.conn, track_id.as_str())?;
            Ok(Some(track))
        }
        None => Ok(None),
    }
}

#[tauri::command]
pub fn list_tracks(
    db: DbState<'_>,
    query: Option<String>,
    activity: Option<String>,
) -> AppResult<Vec<TrackSummary>> {
    let database = lock(&db)?;
    let query = query.unwrap_or_default().trim().to_string();
    let activity = activity.unwrap_or_default().trim().to_string();
    let sql = format!(
        "SELECT {} FROM tracks
         WHERE (?1 = '' OR name LIKE '%' || ?1 || '%' OR COALESCE(note, '') LIKE '%' || ?1 || '%')
           AND (?2 = '' OR activity = ?2)
         ORDER BY started_at DESC",
        TrackSummary::COLUMNS
    );
    let mut stmt = database.conn.prepare(&sql)?;
    let rows = stmt.query_map(params![query, activity], TrackSummary::from_row)?;
    let mut summaries = rows.collect::<rusqlite::Result<Vec<_>>>()?;
    for summary in &mut summaries {
        let points = load_points(&database.conn, &summary.id)?;
        summary.preview = downsample(&points, 48);
    }
    Ok(summaries)
}

#[tauri::command]
pub fn get_track(db: DbState<'_>, id: String) -> AppResult<Track> {
    let database = lock(&db)?;
    build_track(&database.conn, &id)
}

#[tauri::command]
pub fn set_route_geometry(db: DbState<'_>, id: String, geometry: String) -> AppResult<()> {
    let database = lock(&db)?;
    if geometry.len() > 4 * 1024 * 1024 {
        return Err(AppError::App("路线几何数据过大".into()));
    }
    let updated = database.conn.execute(
        "UPDATE tracks SET route_geometry = ?2 WHERE id = ?1",
        params![id, geometry],
    )?;
    if updated == 0 {
        return Err(AppError::App("轨迹不存在或已被删除".into()));
    }
    Ok(())
}

#[tauri::command]
pub fn list_annotations(
    db: DbState<'_>,
    track_id: String,
) -> AppResult<Vec<TrackAnnotation>> {
    let database = lock(&db)?;
    let mut stmt = database.conn.prepare(
        "SELECT id, track_id, ts, lat, lon, photo, created_at
         FROM annotations WHERE track_id = ?1 ORDER BY ts ASC",
    )?;
    let rows = stmt.query_map([track_id], |row| {
        Ok(TrackAnnotation {
            id: row.get(0)?,
            track_id: row.get(1)?,
            ts: row.get(2)?,
            lat: row.get(3)?,
            lon: row.get(4)?,
            photo: row.get(5)?,
            created_at: row.get(6)?,
        })
    })?;
    rows.collect::<rusqlite::Result<Vec<_>>>()
        .map_err(AppError::from)
}

#[tauri::command]
pub fn add_annotation(
    db: DbState<'_>,
    track_id: String,
    ts: i64,
    lat: f64,
    lon: f64,
    photo: String,
) -> AppResult<TrackAnnotation> {
    if photo.trim().is_empty() {
        return Err(AppError::App("标注照片为空".into()));
    }
    let database = lock(&db)?;
    summary_by_id(&database.conn, &track_id)?;
    let annotation = TrackAnnotation {
        id: Uuid::new_v4().to_string(),
        track_id,
        ts,
        lat,
        lon,
        photo,
        created_at: Utc::now().timestamp_millis(),
    };
    database.conn.execute(
        "INSERT INTO annotations (id, track_id, ts, lat, lon, photo, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            annotation.id,
            annotation.track_id,
            annotation.ts,
            annotation.lat,
            annotation.lon,
            annotation.photo,
            annotation.created_at
        ],
    )?;
    Ok(annotation)
}

#[tauri::command]
pub fn delete_annotation(db: DbState<'_>, id: String) -> AppResult<()> {
    let database = lock(&db)?;
    database
        .conn
        .execute("DELETE FROM annotations WHERE id = ?1", [id])?;
    Ok(())
}

#[tauri::command]
pub fn delete_track(db: DbState<'_>, id: String) -> AppResult<()> {
    discard_track(db, id)
}

#[tauri::command]
pub fn rename_track(db: DbState<'_>, id: String, name: String) -> AppResult<TrackSummary> {
    let database = lock(&db)?;
    let name = truncate_chars(&name, 60);
    if name.is_empty() {
        return Err(AppError::App("名称不能为空".into()));
    }
    database.conn.execute(
        "UPDATE tracks SET name = ?2 WHERE id = ?1",
        params![id, name],
    )?;
    summary_by_id(&database.conn, &id)
}

#[tauri::command]
pub fn update_note(db: DbState<'_>, id: String, note: String) -> AppResult<TrackSummary> {
    let database = lock(&db)?;
    let note = truncate_chars(&note, 500);
    let value = if note.is_empty() { None } else { Some(note) };
    database.conn.execute(
        "UPDATE tracks SET note = ?2 WHERE id = ?1",
        params![id, value],
    )?;
    summary_by_id(&database.conn, &id)
}

fn import_points(
    database: &Database,
    parsed: gpxio::ParsedGpx,
    fallback_name: &str,
    activity: Option<String>,
) -> AppResult<Track> {
    if parsed.points.len() < 2 {
        return Err(AppError::Gpx("轨迹点少于 2 个，无法生成轨迹".into()));
    }
    let activity = activity
        .filter(|value| is_valid_activity(value))
        .unwrap_or_else(|| "walk".to_string());
    let name = truncate_chars(parsed.name.as_deref().unwrap_or(fallback_name), 60);
    let now = Utc::now().timestamp_millis();
    let started_at = parsed.points.first().map(|p| p.ts).unwrap_or(now);
    let ended_at = parsed.points.last().map(|p| p.ts).unwrap_or(now);
    let id = Uuid::new_v4().to_string();

    database.conn.execute(
        "INSERT INTO tracks (id, name, activity, started_at, ended_at, created_at, paused_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0)",
        params![id, name, activity, started_at, ended_at, now],
    )?;
    insert_points(&database.conn, &id, 0, &parsed.points)?;
    recompute(&database.conn, &id, Some(ended_at))?;

    let summary = summary_by_id(&database.conn, &id)?;
    if let Some(egg) = pick_egg(&summary.id, &summary.activity, summary.distance_m) {
        database
            .conn
            .execute("UPDATE tracks SET egg_id = ?2 WHERE id = ?1", params![id, egg.id])?;
    }
    build_track(&database.conn, &id)
}

#[tauri::command]
pub fn import_gpx_file(
    db: DbState<'_>,
    path: String,
    activity: Option<String>,
) -> AppResult<Track> {
    let database = lock(&db)?;
    let content = std::fs::read_to_string(&path)?;
    let parsed = gpxio::parse(&content)?;
    let fallback_name = PathBuf::from(&path)
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("导入的轨迹")
        .to_string();
    import_points(&database, parsed, &fallback_name, activity)
}

#[tauri::command]
pub fn import_gpx_text(
    db: DbState<'_>,
    content: String,
    name: Option<String>,
    activity: Option<String>,
) -> AppResult<Track> {
    let database = lock(&db)?;
    let parsed = gpxio::parse(&content)?;
    let fallback_name = name
        .map(|value| truncate_chars(&value, 60))
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "导入的轨迹".to_string());
    import_points(&database, parsed, &fallback_name, activity)
}

#[tauri::command]
pub fn export_gpx_text(db: DbState<'_>, id: String) -> AppResult<String> {
    let database = lock(&db)?;
    let track = build_track(&database.conn, &id)?;
    Ok(gpxio::to_gpx(&track))
}

fn default_gpx_name(track: &Track) -> String {
    let date = chrono::DateTime::<Utc>::from_timestamp_millis(track.meta.started_at)
        .map(|value| value.with_timezone(&Local).format("%Y%m%d").to_string())
        .unwrap_or_else(|| "track".to_string());
    format!("{}-{}.gpx", sanitize_filename(&track.meta.name), date)
}

#[tauri::command]
pub fn save_gpx_file(db: DbState<'_>, id: String, path: String) -> AppResult<String> {
    let text = export_gpx_text(db, id)?;
    std::fs::write(&path, text)?;
    Ok(path)
}

#[tauri::command]
pub fn save_gpx_to_documents(app: AppHandle, db: DbState<'_>, id: String) -> AppResult<String> {
    let text = {
        let database = lock(&db)?;
        let track = build_track(&database.conn, &id)?;
        gpxio::to_gpx(&track)
    };
    let dir = app
        .path()
        .document_dir()
        .map_err(|e| AppError::App(format!("无法获取文档目录：{e}")))?
        .join("QinJi");
    std::fs::create_dir_all(&dir)?;

    let file_name = {
        let database = lock(&db)?;
        let track = build_track(&database.conn, &id)?;
        default_gpx_name(&track)
    };
    let path = dir.join(file_name);
    std::fs::write(&path, text)?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub fn save_poster(app: AppHandle, data_url: String, name: String) -> AppResult<String> {
    let payload = data_url
        .split_once(',')
        .map(|(_, value)| value)
        .unwrap_or(&data_url);
    let bytes = BASE64
        .decode(payload)
        .map_err(|e| AppError::App(format!("图片数据无效：{e}")))?;
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| AppError::App(format!("无法获取应用目录：{e}")))?
        .join("posters");
    std::fs::create_dir_all(&dir)?;
    let mime = data_url
        .trim()
        .strip_prefix("data:")
        .and_then(|rest| rest.split_once(';').map(|(m, _)| m.to_ascii_lowercase()))
        .unwrap_or_default();
    let ext = match mime.as_str() {
        "image/jpeg" | "image/jpg" => "jpg",
        "image/webp" => "webp",
        _ => "png",
    };
    let file_name = format!(
        "{}-{}.{}",
        sanitize_filename(&name),
        Local::now().format("%Y%m%d-%H%M%S"),
        ext
    );
    let path = dir.join(file_name);
    std::fs::write(&path, bytes)?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub fn get_eggs() -> Vec<crate::models::EggSign> {
    crate::eggs::EGGS.to_vec()
}

#[tauri::command]
pub fn get_stats(db: DbState<'_>) -> AppResult<GlobalStats> {
    let database = lock(&db)?;
    let (track_count, total_distance_m, total_duration_s, total_elevation_gain, longest_distance_m) =
        database.conn.query_row(
            "SELECT COUNT(*), COALESCE(SUM(distance_m), 0), COALESCE(SUM(duration_s), 0),
                    COALESCE(SUM(elevation_gain), 0), COALESCE(MAX(distance_m), 0)
             FROM tracks WHERE ended_at IS NOT NULL",
            [],
            |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, f64>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, f64>(3)?,
                    row.get::<_, f64>(4)?,
                ))
            },
        )?;

    let mut stmt = database.conn.prepare(
        "SELECT activity, COUNT(*), COALESCE(SUM(distance_m), 0), COALESCE(SUM(duration_s), 0)
         FROM tracks WHERE ended_at IS NOT NULL GROUP BY activity
         ORDER BY SUM(distance_m) DESC",
    )?;
    let activities = stmt
        .query_map([], |row| {
            Ok(ActivityStats {
                activity: row.get(0)?,
                count: row.get(1)?,
                distance_m: row.get(2)?,
                duration_s: row.get(3)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    Ok(GlobalStats {
        track_count,
        total_distance_m,
        total_duration_s,
        total_elevation_gain,
        longest_distance_m,
        activities,
    })
}
