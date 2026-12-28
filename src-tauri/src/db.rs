use std::path::Path;

use rusqlite::Connection;

use crate::models::TrackPoint;

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS tracks (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    activity TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    ended_at INTEGER,
    distance_m REAL NOT NULL DEFAULT 0,
    duration_s INTEGER NOT NULL DEFAULT 0,
    moving_duration_s INTEGER NOT NULL DEFAULT 0,
    avg_speed REAL NOT NULL DEFAULT 0,
    max_speed REAL NOT NULL DEFAULT 0,
    elevation_gain REAL NOT NULL DEFAULT 0,
    point_count INTEGER NOT NULL DEFAULT 0,
    egg_id TEXT,
    note TEXT,
    created_at INTEGER NOT NULL,
    paused_ms INTEGER NOT NULL DEFAULT 0,
    paused_at INTEGER,
    route_geometry TEXT
);

CREATE TABLE IF NOT EXISTS points (
    track_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    lat REAL NOT NULL,
    lon REAL NOT NULL,
    ele REAL,
    ts INTEGER NOT NULL,
    speed REAL,
    accuracy REAL,
    PRIMARY KEY (track_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_points_track ON points(track_id, seq);
CREATE TABLE IF NOT EXISTS annotations (
    id TEXT PRIMARY KEY,
    track_id TEXT NOT NULL,
    ts INTEGER NOT NULL,
    lat REAL NOT NULL,
    lon REAL NOT NULL,
    photo TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_annotations_track ON annotations(track_id, ts);
CREATE INDEX IF NOT EXISTS idx_tracks_started ON tracks(started_at DESC);
"#;

pub struct Database {
    pub conn: Connection,
}

impl Database {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        let conn = Connection::open(path)?;
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;")?;
        conn.execute_batch(SCHEMA)?;
        // 旧版本数据库没有路线吸附几何列，启动时自动补齐。
        let has_route_geometry: bool = conn
            .prepare("PRAGMA table_info(tracks)")?
            .query_map([], |row| row.get::<_, String>(1))?
            .filter_map(Result::ok)
            .any(|name| name == "route_geometry");
        if !has_route_geometry {
            conn.execute_batch("ALTER TABLE tracks ADD COLUMN route_geometry TEXT;")?;
        }
        let stale_before = chrono::Utc::now().timestamp_millis() - 24 * 60 * 60 * 1000;
        conn.execute(
            "UPDATE tracks SET ended_at = COALESCE((SELECT MAX(ts) FROM points WHERE track_id = tracks.id), started_at), paused_at = NULL
             WHERE ended_at IS NULL AND started_at < ?1",
            [stale_before],
        )?;
        Ok(Self { conn })
    }
}

pub fn load_points(conn: &Connection, track_id: &str) -> rusqlite::Result<Vec<TrackPoint>> {
    let mut stmt = conn.prepare(
        "SELECT lat, lon, ele, ts, speed, accuracy FROM points WHERE track_id = ?1 ORDER BY seq ASC",
    )?;
    let rows = stmt.query_map([track_id], |row| {
        Ok(TrackPoint {
            lat: row.get(0)?,
            lon: row.get(1)?,
            ele: row.get(2)?,
            ts: row.get(3)?,
            speed: row.get(4)?,
            accuracy: row.get(5)?,
        })
    })?;
    rows.collect()
}

pub fn last_point(conn: &Connection, track_id: &str) -> rusqlite::Result<Option<TrackPoint>> {
    let mut stmt = conn.prepare(
        "SELECT lat, lon, ele, ts, speed, accuracy FROM points WHERE track_id = ?1 ORDER BY seq DESC LIMIT 1",
    )?;
    let mut rows = stmt.query([track_id])?;
    if let Some(row) = rows.next()? {
        Ok(Some(TrackPoint {
            lat: row.get(0)?,
            lon: row.get(1)?,
            ele: row.get(2)?,
            ts: row.get(3)?,
            speed: row.get(4)?,
            accuracy: row.get(5)?,
        }))
    } else {
        Ok(None)
    }
}

pub fn next_seq(conn: &Connection, track_id: &str) -> rusqlite::Result<i64> {
    conn.query_row(
        "SELECT COALESCE(MAX(seq), -1) + 1 FROM points WHERE track_id = ?1",
        [track_id],
        |row| row.get(0),
    )
}
