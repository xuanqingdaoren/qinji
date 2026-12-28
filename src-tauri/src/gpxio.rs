use std::fmt::Write as _;

use chrono::{DateTime, SecondsFormat, TimeZone, Utc};
use roxmltree::Document;

use crate::error::AppError;
use crate::models::{Track, TrackPoint};

pub struct ParsedGpx {
    pub name: Option<String>,
    pub points: Vec<TrackPoint>,
}

fn parse_time(value: &str) -> Option<i64> {
    DateTime::parse_from_rfc3339(value.trim())
        .ok()
        .map(|dt| dt.timestamp_millis())
}

pub fn parse(xml: &str) -> Result<ParsedGpx, AppError> {
    let document = Document::parse(xml).map_err(|e| AppError::Gpx(e.to_string()))?;

    let child_text = |node: roxmltree::Node<'_, '_>, tag: &str| {
        node.children()
            .find(|c| c.has_tag_name(tag))
            .and_then(|c| c.text())
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(|value| value.to_string())
    };

    let root = document.root_element();
    let track_node = document.descendants().find(|n| n.has_tag_name("trk"));
    // 名称优先取 trk/name，其次 metadata/name，最后兼容两步路写在根 extensions 下的 name。
    let name = track_node
        .and_then(|node| child_text(node, "name"))
        .or_else(|| {
            document
                .descendants()
                .find(|n| n.has_tag_name("metadata"))
                .and_then(|node| child_text(node, "name"))
        })
        .or_else(|| {
            root.children()
                .find(|c| c.has_tag_name("extensions"))
                .and_then(|node| child_text(node, "name"))
        });

    let mut nodes: Vec<_> = document
        .descendants()
        .filter(|n| n.has_tag_name("trkpt"))
        .collect();
    if nodes.is_empty() {
        nodes = document
            .descendants()
            .filter(|n| n.has_tag_name("rtept"))
            .collect();
    }

    let mut points: Vec<TrackPoint> = Vec::new();
    for node in nodes {
        let lat = node.attribute("lat").and_then(|v| v.parse::<f64>().ok());
        let lon = node.attribute("lon").and_then(|v| v.parse::<f64>().ok());
        let (Some(lat), Some(lon)) = (lat, lon) else {
            continue;
        };
        if !lat.is_finite() || !lon.is_finite() || lat.abs() > 90.0 || lon.abs() > 180.0 {
            continue;
        }
        let ele = node
            .children()
            .find(|c| c.has_tag_name("ele"))
            .and_then(|c| c.text())
            .and_then(|v| v.trim().parse::<f64>().ok());
        let ts = node
            .children()
            .find(|c| c.has_tag_name("time"))
            .and_then(|c| c.text())
            .and_then(parse_time);

        points.push(TrackPoint {
            lat,
            lon,
            ele,
            ts: ts.unwrap_or(0),
            speed: None,
            accuracy: None,
        });
    }

    if points.is_empty() {
        return Err(AppError::Gpx("没有找到可用的轨迹点".into()));
    }

    let now = Utc::now().timestamp_millis();
    let has_time = points.iter().any(|p| p.ts > 0);
    if !has_time {
        let step = 5_000;
        let total = points.len() as i64;
        for (index, point) in points.iter_mut().enumerate() {
            point.ts = now - (total - 1 - index as i64) * step;
        }
    } else {
        let step = 5_000;
        let first_valid = points.iter().position(|p| p.ts > 0).unwrap_or(0);
        let first_ts = points[first_valid].ts;
        for index in 0..first_valid {
            points[index].ts = first_ts - (first_valid - index) as i64 * step;
        }
        let mut previous_ts = points[first_valid].ts;
        for point in points.iter_mut().skip(first_valid + 1) {
            if point.ts <= 0 {
                point.ts = previous_ts + step;
            }
            previous_ts = point.ts;
        }
    }

    for index in 1..points.len() {
        if points[index].ts <= points[index - 1].ts {
            points[index].ts = points[index - 1].ts + 1_000;
        }
    }

    Ok(ParsedGpx { name, points })
}

fn escape_xml(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn iso_time(ts: i64) -> String {
    Utc.timestamp_millis_opt(ts)
        .single()
        .unwrap_or_else(Utc::now)
        .to_rfc3339_opts(SecondsFormat::Millis, true)
}

pub fn to_gpx(track: &Track) -> String {
    let mut output = String::with_capacity(track.points.len() * 96 + 512);
    output.push_str("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
    output.push_str(
        "<gpx version=\"1.1\" creator=\"QinJi\" xmlns=\"http://www.topografix.com/GPX/1/1\" \
         xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\" \
         xsi:schemaLocation=\"http://www.topografix.com/GPX/1/1 \
         http://www.topografix.com/GPX/1/1/gpx.xsd\">\n",
    );
    let _ = writeln!(
        output,
        "  <metadata><name>{}</name><time>{}</time></metadata>",
        escape_xml(&track.meta.name),
        iso_time(track.meta.started_at)
    );
    let _ = writeln!(
        output,
        "  <trk>\n    <name>{}</name>\n    <type>{}</type>\n    <trkseg>",
        escape_xml(&track.meta.name),
        escape_xml(&track.meta.activity)
    );
    for point in &track.points {
        let _ = write!(
            output,
            "      <trkpt lat=\"{:.7}\" lon=\"{:.7}\">",
            point.lat, point.lon
        );
        if let Some(ele) = point.ele {
            let _ = write!(output, "<ele>{:.2}</ele>", ele);
        }
        let _ = write!(output, "<time>{}</time></trkpt>\n", iso_time(point.ts));
    }
    output.push_str("    </trkseg>\n  </trk>\n</gpx>\n");
    output
}
