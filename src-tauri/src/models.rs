use serde::{Deserialize, Serialize};

/// 轨迹中的一个采样点。时间戳统一使用毫秒。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackPoint {
    pub lat: f64,
    pub lon: f64,
    #[serde(default)]
    pub ele: Option<f64>,
    pub ts: i64,
    #[serde(default)]
    pub speed: Option<f64>,
    #[serde(default)]
    pub accuracy: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackSummary {
    pub id: String,
    pub name: String,
    pub activity: String,
    pub started_at: i64,
    pub ended_at: Option<i64>,
    pub distance_m: f64,
    pub duration_s: i64,
    pub moving_duration_s: i64,
    pub avg_speed: f64,
    pub max_speed: f64,
    pub elevation_gain: f64,
    pub point_count: i64,
    pub egg_id: Option<String>,
    pub note: Option<String>,
    pub created_at: i64,
    pub paused_ms: i64,
    pub paused_at: Option<i64>,
    /// 收藏列表缩略图使用的简化坐标（纬度、经度）。
    #[serde(default)]
    pub preview: Vec<[f64; 2]>,
}

impl TrackSummary {
    pub const COLUMNS: &'static str = "id, name, activity, started_at, ended_at, distance_m, duration_s, \
        moving_duration_s, avg_speed, max_speed, elevation_gain, point_count, egg_id, note, created_at, \
        paused_ms, paused_at";

    pub fn from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            id: row.get(0)?,
            name: row.get(1)?,
            activity: row.get(2)?,
            started_at: row.get(3)?,
            ended_at: row.get(4)?,
            distance_m: row.get(5)?,
            duration_s: row.get(6)?,
            moving_duration_s: row.get(7)?,
            avg_speed: row.get(8)?,
            max_speed: row.get(9)?,
            elevation_gain: row.get(10)?,
            point_count: row.get(11)?,
            egg_id: row.get(12)?,
            note: row.get(13)?,
            created_at: row.get(14)?,
            paused_ms: row.get(15)?,
            paused_at: row.get(16)?,
            preview: Vec::new(),
        })
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    #[serde(flatten)]
    pub meta: TrackSummary,
    pub points: Vec<TrackPoint>,
    /// 地图匹配后贴合道路的路线几何（JSON 坐标数组 [[lon, lat], ...]）。
    #[serde(default)]
    pub route_geometry: Option<String>,
}

/// 记录过程中返回给前端的实时快照。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackSnapshot {
    pub id: String,
    pub started_at: i64,
    pub distance_m: f64,
    pub duration_s: i64,
    pub moving_duration_s: i64,
    pub avg_speed: f64,
    pub max_speed: f64,
    pub elevation_gain: f64,
    pub point_count: i64,
    pub paused_ms: i64,
    pub paused_at: Option<i64>,
    pub last_point: Option<TrackPoint>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackAnnotation {
    pub id: String,
    pub track_id: String,
    pub ts: i64,
    pub lat: f64,
    pub lon: f64,
    pub photo: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityStats {
    pub activity: String,
    pub count: i64,
    pub distance_m: f64,
    pub duration_s: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalStats {
    pub track_count: i64,
    pub total_distance_m: f64,
    pub total_duration_s: i64,
    pub total_elevation_gain: f64,
    pub longest_distance_m: f64,
    pub activities: Vec<ActivityStats>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EggSign {
    pub id: &'static str,
    pub title: &'static str,
    pub subtitle: &'static str,
    pub tone: &'static str,
}
