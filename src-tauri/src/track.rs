use crate::models::TrackPoint;

const EARTH_RADIUS_M: f64 = 6_371_008.8;
/// 超过这个间隔视为停留/信号中断，不计入移动时长。
const MOVING_GAP_MS: i64 = 30_000;
/// 超过这个间隔不再用直线距离补算路程。
const MAX_LINK_GAP_MS: i64 = 600_000;

pub fn haversine(a: &TrackPoint, b: &TrackPoint) -> f64 {
    let lat1 = a.lat.to_radians();
    let lat2 = b.lat.to_radians();
    let dlat = (b.lat - a.lat).to_radians();
    let dlon = (b.lon - a.lon).to_radians();
    let h = (dlat / 2.0).sin().powi(2) + lat1.cos() * lat2.cos() * (dlon / 2.0).sin().powi(2);
    2.0 * EARTH_RADIUS_M * h.clamp(0.0, 1.0).sqrt().asin()
}

#[derive(Debug, Clone, Default)]
pub struct Computed {
    pub distance_m: f64,
    pub duration_s: i64,
    pub moving_duration_s: i64,
    pub avg_speed: f64,
    pub max_speed: f64,
    pub elevation_gain: f64,
    pub point_count: i64,
}

pub fn compute(
    points: &[TrackPoint],
    started_at: i64,
    ended_at: i64,
    paused_ms: i64,
) -> Computed {
    let mut distance_m = 0.0;
    let mut moving_ms: i64 = 0;
    let mut elevation_gain = 0.0;
    let mut max_speed: f64 = 0.0;

    for pair in points.windows(2) {
        let a = &pair[0];
        let b = &pair[1];
        let dt_ms = b.ts - a.ts;
        if dt_ms <= 0 || dt_ms > MAX_LINK_GAP_MS {
            continue;
        }
        let d = haversine(a, b);
        distance_m += d;

        if dt_ms <= MOVING_GAP_MS {
            moving_ms += dt_ms;
            let seconds = dt_ms as f64 / 1000.0;
            if seconds >= 1.0 {
                let speed = d / seconds;
                if speed.is_finite() && speed < 90.0 {
                    max_speed = max_speed.max(speed);
                }
            }
        }

        if let (Some(e1), Some(e2)) = (a.ele, b.ele) {
            let diff = e2 - e1;
            if diff > 1.0 && diff < 200.0 {
                elevation_gain += diff;
            }
        }
    }

    for point in points {
        if let Some(speed) = point.speed {
            if speed.is_finite() && speed > 0.0 && speed < 90.0 {
                max_speed = max_speed.max(speed);
            }
        }
    }

    let elapsed_ms = (ended_at - started_at).max(0);
    let duration_s = ((elapsed_ms - paused_ms.max(0)).max(0) as f64 / 1000.0).round() as i64;
    let moving_duration_s = (moving_ms as f64 / 1000.0).round() as i64;
    let basis = if moving_duration_s > 0 { moving_duration_s } else { duration_s };
    let avg_speed = if basis > 0 { distance_m / basis as f64 } else { 0.0 };

    Computed {
        distance_m,
        duration_s,
        moving_duration_s,
        avg_speed,
        max_speed,
        elevation_gain,
        point_count: points.len() as i64,
    }
}

/// 过滤漂移点与重复点，避免把 GPS 抖动算进里程。
pub fn clean_incoming(
    last: Option<&TrackPoint>,
    incoming: Vec<TrackPoint>,
    activity: &str,
) -> Vec<TrackPoint> {
    let mut out: Vec<TrackPoint> = Vec::new();
    let mut prev = last.cloned();
    let min_move = match activity {
        "drive" => 3.0,
        "moto" => 2.0,
        "bike" => 1.0,
        _ => 0.6,
    };

    for point in incoming {
        if !point.lat.is_finite()
            || !point.lon.is_finite()
            || point.lat.abs() > 90.0
            || point.lon.abs() > 180.0
            || point.ts <= 0
        {
            continue;
        }
        if point.accuracy.map(|a| a > 120.0).unwrap_or(false) {
            continue;
        }
        if let Some(previous) = &prev {
            if point.ts <= previous.ts {
                continue;
            }
            let distance = haversine(previous, &point);
            let seconds = (point.ts - previous.ts) as f64 / 1000.0;
            if distance < min_move && seconds < 10.0 {
                continue;
            }
            if seconds > 0.0 && distance / seconds > 90.0 {
                continue;
            }
        }
        prev = Some(point.clone());
        out.push(point);
    }

    out
}
