import type {
  Activity,
  ActivityStats,
  GlobalStats,
  Track,
  TrackAnnotation,
  TrackPoint,
  TrackSnapshot,
  TrackSummary,
} from "../types";
import { EGG_SIGNS } from "./eggs";
import { computeRouteStats } from "./route";

interface MockDB {
  tracks: Track[];
  annotations: TrackAnnotation[];
}

const STORAGE_KEY = "qinji.mock.v1";

function hashEgg(id: string, activity: string, distanceM: number): string | null {
  if (distanceM < 200) return null;
  let hash = 2166136261;
  const seed = `${id}:${activity}:${Math.round(distanceM / 100)}`;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return EGG_SIGNS[hash % EGG_SIGNS.length].id;
}

function interpolate(coords: Array<[number, number]>, count: number): Array<[number, number]> {
  const points: Array<[number, number]> = [];
  const segments: number[] = [];
  let total = 0;
  for (let i = 1; i < coords.length; i += 1) {
    const d = Math.hypot(coords[i][0] - coords[i - 1][0], coords[i][1] - coords[i - 1][1]);
    segments.push(d);
    total += d;
  }
  for (let i = 0; i < count; i += 1) {
    let target = (total * i) / Math.max(1, count - 1);
    let index = 0;
    while (index < segments.length - 1 && target > segments[index]) {
      target -= segments[index];
      index += 1;
    }
    const ratio = segments[index] > 0 ? Math.min(1, target / segments[index]) : 0;
    const a = coords[index];
    const b = coords[index + 1] ?? coords[index];
    points.push([a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio]);
  }
  return points;
}

function downsample(points: TrackPoint[], max = 48): Array<[number, number]> {
  if (points.length === 0) return [];
  if (points.length <= max) return points.map((point) => [point.lat, point.lon]);
  const result: Array<[number, number]> = [];
  for (let i = 0; i < max; i += 1) {
    const point = points[Math.round((i * (points.length - 1)) / (max - 1))];
    result.push([point.lat, point.lon]);
  }
  return result;
}

function buildTrack(
  name: string,
  activity: Activity,
  coords: Array<[number, number]>,
  startedAt: number,
  durationMin: number,
  sampleCount = 90,
): Track {
  const sampled = interpolate(coords, sampleCount);
  const durationMs = durationMin * 60 * 1000;
  const points: TrackPoint[] = sampled.map(([lat, lon], index) => ({
    lat,
    lon,
    ele: 400 + Math.sin(index / 6) * 18 + index * 0.15,
    ts: startedAt + Math.round((durationMs * index) / (sampleCount - 1)),
    speed: null,
    accuracy: 6,
  }));
  const stats = computeRouteStats(points);
  const endedAt = startedAt + durationMs;
  const durationS = Math.round(durationMs / 1000);
  return {
    id: `demo-${activity}-${startedAt}`,
    name,
    activity,
    startedAt,
    endedAt,
    distanceM: stats.distanceM,
    durationS,
    movingDurationS: stats.movingDurationS,
    avgSpeed: stats.distanceM / Math.max(1, durationS),
    maxSpeed: stats.maxSpeed,
    elevationGain: stats.elevationGain,
    pointCount: points.length,
    eggId: hashEgg(`demo-${activity}-${startedAt}`, activity, stats.distanceM),
    note: null,
    createdAt: startedAt,
    pausedMs: 0,
    pausedAt: null,
    preview: downsample(points),
    points,
  };
}

function seed(): MockDB {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  return {
    tracks: [
      buildTrack(
        "城墙根下的清晨",
        "walk",
        [
          [34.2658, 108.9421],
          [34.2672, 108.9502],
          [34.2661, 108.9598],
          [34.2622, 108.9651],
          [34.2588, 108.9622],
          [34.2573, 108.9524],
          [34.2601, 108.9448],
          [34.2658, 108.9421],
        ],
        now - day * 2 - 3 * 60 * 60 * 1000,
        62,
        120,
      ),
      buildTrack(
        "曲江池的晚风",
        "walk",
        [
          [34.2012, 108.9911],
          [34.2038, 108.9954],
          [34.2029, 109.0018],
          [34.1988, 109.0042],
          [34.1951, 109.0006],
          [34.1947, 108.9947],
          [34.1979, 108.9902],
          [34.2012, 108.9911],
        ],
        now - day * 5 - 2 * 60 * 60 * 1000,
        48,
        100,
      ),
      buildTrack(
        "环山路的一段起伏",
        "bike",
        [
          [34.0531, 108.8711],
          [34.0452, 108.8893],
          [34.0388, 108.9105],
          [34.0312, 108.9288],
          [34.0244, 108.9501],
          [34.0201, 108.9723],
          [34.0168, 108.9902],
        ],
        now - day * 9 - 5 * 60 * 60 * 1000,
        96,
        160,
      ),
      buildTrack(
        "骊山脚下的绕行",
        "moto",
        [
          [34.3621, 109.2122],
          [34.3588, 109.2251],
          [34.3512, 109.2388],
          [34.3411, 109.2452],
          [34.3322, 109.2399],
          [34.3301, 109.2288],
          [34.3388, 109.2188],
        ],
        now - day * 14 - 6 * 60 * 60 * 1000,
        54,
        120,
      ),
    ],
    annotations: [],
  };
}

let cache: MockDB | null = null;

function read(): MockDB {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      cache = JSON.parse(raw) as MockDB;
      if (!Array.isArray(cache.annotations)) cache.annotations = [];
      return cache;
    }
  } catch {
    // 忽略损坏的本地数据，重新播种
  }
  cache = seed();
  write(cache);
  return cache;
}

function write(db: MockDB): void {
  cache = db;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // 浏览器存储不可用时仅保留内存数据
  }
}

function stripPoints(track: Track): TrackSummary {
  const { points: _points, ...summary } = track;
  return summary;
}

function snapshotOf(track: Track): TrackSnapshot {
  const now = Date.now();
  const ended = track.endedAt ?? now;
  const extraPause = track.pausedAt ? Math.max(0, ended - track.pausedAt) : 0;
  const pausedMs = track.pausedMs + extraPause;
  const durationS = Math.max(
    0,
    Math.round((ended - track.startedAt - pausedMs) / 1000),
  );
  const stats = computeRouteStats(track.points);
  return {
    id: track.id,
    startedAt: track.startedAt,
    distanceM: stats.distanceM,
    durationS,
    movingDurationS: stats.movingDurationS,
    avgSpeed: stats.avgSpeed,
    maxSpeed: stats.maxSpeed,
    elevationGain: stats.elevationGain,
    pointCount: track.points.length,
    pausedMs: track.pausedMs,
    pausedAt: track.pausedAt,
    lastPoint: track.points[track.points.length - 1] ?? null,
  };
}

function recompute(track: Track): void {
  const stats = computeRouteStats(track.points);
  const ended = track.endedAt ?? Date.now();
  const extraPause = track.pausedAt ? Math.max(0, ended - track.pausedAt) : 0;
  track.distanceM = stats.distanceM;
  track.movingDurationS = stats.movingDurationS;
  track.avgSpeed = stats.avgSpeed;
  track.maxSpeed = stats.maxSpeed;
  track.elevationGain = stats.elevationGain;
  track.pointCount = track.points.length;
  track.preview = downsample(track.points);
  track.durationS = Math.max(
    0,
    Math.round((ended - track.startedAt - track.pausedMs - extraPause) / 1000),
  );
}

function parseTime(value: string | null): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseGpx(content: string): { name: string | null; points: TrackPoint[] } {
  const doc = new DOMParser().parseFromString(content, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("GPX 文件格式不正确");
  const name = doc.querySelector("trk > name")?.textContent?.trim() ?? null;
  let nodes = Array.from(doc.querySelectorAll("trkpt"));
  if (nodes.length === 0) nodes = Array.from(doc.querySelectorAll("rtept"));
  const points: TrackPoint[] = [];
  for (const node of nodes) {
    const lat = Number(node.getAttribute("lat"));
    const lon = Number(node.getAttribute("lon"));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const eleText = node.querySelector("ele")?.textContent;
    const ele = eleText ? Number(eleText) : null;
    const time = parseTime(node.querySelector("time")?.textContent ?? null);
    points.push({
      lat,
      lon,
      ele: Number.isFinite(ele as number) ? ele : null,
      ts: time ?? 0,
      speed: null,
      accuracy: null,
    });
  }
  if (points.length === 0) throw new Error("没有找到可用的轨迹点");
  const now = Date.now();
  if (points.every((point) => point.ts === 0)) {
    points.forEach((point, index) => {
      point.ts = now - (points.length - 1 - index) * 5000;
    });
  } else {
    let previous = points.find((point) => point.ts > 0)?.ts ?? now;
    for (const point of points) {
      if (point.ts <= 0) point.ts = previous + 5000;
      previous = point.ts;
    }
  }
  return { name, points };
}

function toGpx(track: Track): string {
  const escape = (value: string) =>
    value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const body = track.points
    .map((point) => {
      const ele =
        typeof point.ele === "number" ? `<ele>${point.ele.toFixed(2)}</ele>` : "";
      return `      <trkpt lat="${point.lat.toFixed(7)}" lon="${point.lon.toFixed(
        7,
      )}">${ele}<time>${new Date(point.ts).toISOString()}</time></trkpt>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="QinJi" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${escape(track.name)}</name><time>${new Date(
    track.startedAt,
  ).toISOString()}</time></metadata>
  <trk>
    <name>${escape(track.name)}</name>
    <type>${track.activity}</type>
    <trkseg>
${body}
    </trkseg>
  </trk>
</gpx>`;
}

function download(filename: string, href: string): void {
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

function statsOf(db: MockDB): GlobalStats {
  const finished = db.tracks.filter((track) => track.endedAt !== null);
  const byActivity = new Map<Activity, ActivityStats>();
  for (const track of finished) {
    const current = byActivity.get(track.activity) ?? {
      activity: track.activity,
      count: 0,
      distanceM: 0,
      durationS: 0,
    };
    current.count += 1;
    current.distanceM += track.distanceM;
    current.durationS += track.durationS;
    byActivity.set(track.activity, current);
  }
  return {
    trackCount: finished.length,
    totalDistanceM: finished.reduce((sum, track) => sum + track.distanceM, 0),
    totalDurationS: finished.reduce((sum, track) => sum + track.durationS, 0),
    totalElevationGain: finished.reduce((sum, track) => sum + track.elevationGain, 0),
    longestDistanceM: finished.reduce((max, track) => Math.max(max, track.distanceM), 0),
    activities: Array.from(byActivity.values()).sort((a, b) => b.distanceM - a.distanceM),
  };
}

export async function mockInvoke<T>(
  command: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  await new Promise((resolve) => setTimeout(resolve, 40));
  const db = read();
  const now = Date.now();

  switch (command) {
    case "create_track": {
      const activity = (args.activity as Activity) || "walk";
      const name = (args.name as string | null) ?? null;
      const track: Track = {
        id: `local-${now}-${Math.random().toString(16).slice(2, 8)}`,
        name:
          name ||
          `${new Date(now).toLocaleDateString("zh-CN", {
            month: "long",
            day: "numeric",
          })} ${
            { walk: "散步", bike: "骑行", moto: "摩旅", drive: "驾车" }[activity]
          }`,
        activity,
        startedAt: now,
        endedAt: null,
        distanceM: 0,
        durationS: 0,
        movingDurationS: 0,
        avgSpeed: 0,
        maxSpeed: 0,
        elevationGain: 0,
        pointCount: 0,
        eggId: null,
        note: null,
        createdAt: now,
        pausedMs: 0,
        pausedAt: null,
        preview: [],
        points: [],
      };
      db.tracks.unshift(track);
      write(db);
      return stripPoints(track) as T;
    }

    case "append_points": {
      const track = db.tracks.find((item) => item.id === args.id);
      if (!track) throw new Error("轨迹不存在");
      const incoming = (args.points as TrackPoint[]) ?? [];
      for (const point of incoming) {
        const last = track.points[track.points.length - 1];
        if (last && point.ts <= last.ts) continue;
        if (point.accuracy && point.accuracy > 120) continue;
        track.points.push(point);
      }
      recompute(track);
      write(db);
      return snapshotOf(track) as T;
    }

    case "pause_track": {
      const track = db.tracks.find((item) => item.id === args.id);
      if (!track) throw new Error("轨迹不存在");
      track.pausedAt = now;
      write(db);
      return snapshotOf(track) as T;
    }

    case "resume_track": {
      const track = db.tracks.find((item) => item.id === args.id);
      if (!track) throw new Error("轨迹不存在");
      if (track.pausedAt) {
        track.pausedMs += Math.max(0, now - track.pausedAt);
        track.pausedAt = null;
      }
      write(db);
      return snapshotOf(track) as T;
    }

    case "finish_track": {
      const track = db.tracks.find((item) => item.id === args.id);
      if (!track) throw new Error("轨迹不存在");
      if (track.endedAt === null) {
        track.endedAt = now;
        if (track.pausedAt) {
          track.pausedMs += Math.max(0, now - track.pausedAt);
          track.pausedAt = null;
        }
        recompute(track);
        track.eggId = hashEgg(track.id, track.activity, track.distanceM);
      }
      write(db);
      return stripPoints(track) as T;
    }

    case "discard_track":
    case "delete_track": {
      db.tracks = db.tracks.filter((item) => item.id !== args.id);
      db.annotations = db.annotations.filter((item) => item.trackId !== args.id);
      write(db);
      return undefined as T;
    }

    case "get_active_track": {
      const track = db.tracks.find((item) => item.endedAt === null) ?? null;
      return (track ? { ...track } : null) as T;
    }

    case "list_tracks": {
      const query = ((args.query as string) ?? "").trim();
      const activity = ((args.activity as string) ?? "").trim();
      const list = db.tracks
        .filter((track) => track.endedAt !== null)
        .filter(
          (track) =>
            (!query ||
              track.name.includes(query) ||
              (track.note ?? "").includes(query)) &&
            (!activity || track.activity === activity),
        )
        .sort((a, b) => b.startedAt - a.startedAt)
        .map(stripPoints);
      return list as T;
    }

    case "get_track": {
      const track = db.tracks.find((item) => item.id === args.id);
      if (!track) throw new Error("轨迹不存在");
      return { ...track } as T;
    }

    case "list_annotations": {
      const trackId = String(args.trackId ?? "");
      return db.annotations
        .filter((item) => item.trackId === trackId)
        .sort((a, b) => a.ts - b.ts) as T;
    }

    case "add_annotation": {
      const track = db.tracks.find((item) => item.id === args.trackId);
      if (!track) throw new Error("轨迹不存在");
      const photo = String(args.photo ?? "");
      if (!photo) throw new Error("标注照片为空");
      const annotation: TrackAnnotation = {
        id: `anno-${now}-${Math.random().toString(16).slice(2, 8)}`,
        trackId: track.id,
        ts: Number(args.ts ?? 0),
        lat: Number(args.lat ?? 0),
        lon: Number(args.lon ?? 0),
        photo,
        createdAt: now,
      };
      db.annotations.push(annotation);
      write(db);
      return annotation as T;
    }

    case "delete_annotation": {
      db.annotations = db.annotations.filter((item) => item.id !== args.id);
      write(db);
      return undefined as T;
    }

    case "rename_track": {
      const track = db.tracks.find((item) => item.id === args.id);
      if (!track) throw new Error("轨迹不存在");
      const name = String(args.name ?? "").trim().slice(0, 60);
      if (!name) throw new Error("名称不能为空");
      track.name = name;
      write(db);
      return stripPoints(track) as T;
    }

    case "update_note": {
      const track = db.tracks.find((item) => item.id === args.id);
      if (!track) throw new Error("轨迹不存在");
      const note = String(args.note ?? "").trim().slice(0, 500);
      track.note = note || null;
      write(db);
      return stripPoints(track) as T;
    }

    case "import_gpx_text": {
      const parsed = parseGpx(String(args.content ?? ""));
      const points = parsed.points;
      const activity = ((args.activity as Activity) || "walk") as Activity;
      const startedAt = points[0].ts;
      const endedAt = points[points.length - 1].ts;
      const id = `import-${now}`;
      const track: Track = {
        id,
        name: String(args.name || parsed.name || "导入的轨迹").slice(0, 60),
        activity,
        startedAt,
        endedAt,
        distanceM: 0,
        durationS: 0,
        movingDurationS: 0,
        avgSpeed: 0,
        maxSpeed: 0,
        elevationGain: 0,
        pointCount: points.length,
        eggId: null,
        note: null,
        createdAt: now,
        pausedMs: 0,
        pausedAt: null,
        preview: downsample(points),
        points,
      };
      recompute(track);
      track.eggId = hashEgg(track.id, track.activity, track.distanceM);
      db.tracks.unshift(track);
      write(db);
      return { ...track } as T;
    }

    case "export_gpx_text": {
      const track = db.tracks.find((item) => item.id === args.id);
      if (!track) throw new Error("轨迹不存在");
      return toGpx(track) as T;
    }

    case "save_gpx_file": {
      const track = db.tracks.find((item) => item.id === args.id);
      if (!track) throw new Error("轨迹不存在");
      const blob = new Blob([toGpx(track)], { type: "application/gpx+xml" });
      const url = URL.createObjectURL(blob);
      download(`${track.name}.gpx`, url);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      return "浏览器下载" as T;
    }

    case "save_gpx_to_documents": {
      return mockInvoke<T>("save_gpx_file", args);
    }

    case "save_poster": {
      const dataUrl = String(args.dataUrl ?? "");
      const name = String(args.name ?? "轨迹");
      download(`${name}.png`, dataUrl);
      return "浏览器下载" as T;
    }

    case "get_stats":
      return statsOf(db) as T;

    case "get_eggs":
      return EGG_SIGNS as T;

    default:
      throw new Error(`演示模式暂不支持命令：${command}`);
  }
}
