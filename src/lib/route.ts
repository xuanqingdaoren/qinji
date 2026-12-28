import type { TrackPoint } from "../types";

const EARTH_RADIUS_M = 6_371_008.8;

export function haversine(a: TrackPoint, b: TrackPoint): number {
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface RouteStats {
  distanceM: number;
  movingDurationS: number;
  avgSpeed: number;
  maxSpeed: number;
  elevationGain: number;
}

export function computeRouteStats(points: TrackPoint[]): RouteStats {
  let distanceM = 0;
  let movingMs = 0;
  let elevationGain = 0;
  let maxSpeed = 0;

  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const dtMs = b.ts - a.ts;
    if (dtMs <= 0 || dtMs > 600_000) continue;
    const d = haversine(a, b);
    distanceM += d;
    if (dtMs <= 30_000) {
      movingMs += dtMs;
      const seconds = dtMs / 1000;
      if (seconds >= 1) maxSpeed = Math.max(maxSpeed, d / seconds);
    }
    if (typeof a.ele === "number" && typeof b.ele === "number") {
      const diff = b.ele - a.ele;
      if (diff > 1 && diff < 200) elevationGain += diff;
    }
  }

  for (const point of points) {
    if (typeof point.speed === "number" && point.speed > 0 && point.speed < 90) {
      maxSpeed = Math.max(maxSpeed, point.speed);
    }
  }

  const movingDurationS = Math.round(movingMs / 1000);
  const avgSpeed = movingDurationS > 0 ? distanceM / movingDurationS : 0;
  return { distanceM, movingDurationS, avgSpeed, maxSpeed, elevationGain };
}

export function routeBounds(points: TrackPoint[]) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const point of points) {
    minLat = Math.min(minLat, point.lat);
    maxLat = Math.max(maxLat, point.lat);
    minLon = Math.min(minLon, point.lon);
    maxLon = Math.max(maxLon, point.lon);
  }
  if (!Number.isFinite(minLat)) {
    return { minLat: 0, maxLat: 0, minLon: 0, maxLon: 0 };
  }
  return { minLat, maxLat, minLon, maxLon };
}

export function projectRoute(
  points: TrackPoint[],
  width: number,
  height: number,
  padding: number,
): Array<{ x: number; y: number }> {
  if (points.length === 0) return [];
  const { minLat, maxLat, minLon, maxLon } = routeBounds(points);
  const innerW = Math.max(1, width - padding * 2);
  const innerH = Math.max(1, height - padding * 2);
  const lonSpan = Math.max(maxLon - minLon, 0.0004);
  const latSpan = Math.max(maxLat - minLat, 0.0004);
  const cos = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const scale = Math.min(innerW / (lonSpan * cos), innerH / latSpan);
  const routeW = lonSpan * cos * scale;
  const routeH = latSpan * scale;
  const offsetX = padding + (innerW - routeW) / 2;
  const offsetY = padding + (innerH - routeH) / 2;

  return points.map((point) => ({
    x: offsetX + (point.lon - minLon) * cos * scale,
    y: offsetY + (maxLat - point.lat) * scale,
  }));
}

export interface DrawRouteOptions {
  background?: string | null;
  grid?: boolean;
  stroke?: string;
  strokeWidth?: number;
  nodes?: boolean;
  progress?: number | null;
  padding?: number;
  emptyText?: string;
}

export function drawRouteOnCanvas(
  canvas: HTMLCanvasElement,
  points: TrackPoint[],
  options: DrawRouteOptions = {},
): void {
  const parentWidth = canvas.clientWidth || canvas.parentElement?.clientWidth || 320;
  const parentHeight = canvas.clientHeight || canvas.parentElement?.clientHeight || 220;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.floor(parentWidth * dpr));
  canvas.height = Math.max(1, Math.floor(parentHeight * dpr));
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, parentWidth, parentHeight);

  const {
    background = null,
    grid = false,
    stroke = "#2E6B4F",
    strokeWidth = 4,
    nodes = false,
    progress = null,
    padding = 22,
    emptyText = "等待轨迹",
  } = options;

  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, parentWidth, parentHeight);
  }

  if (grid) {
    ctx.strokeStyle = "rgba(28, 33, 29, 0.055)";
    ctx.lineWidth = 1;
    const step = 34;
    for (let x = step; x < parentWidth; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, parentHeight);
      ctx.stroke();
    }
    for (let y = step; y < parentHeight; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(parentWidth, y);
      ctx.stroke();
    }
  }

  if (points.length === 0) {
    ctx.fillStyle = "rgba(28, 33, 29, 0.35)";
    ctx.font =
      '500 13px "PingFang SC", "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(emptyText, parentWidth / 2, parentHeight / 2);
    return;
  }

  const projected = projectRoute(points, parentWidth, parentHeight, padding);
  if (projected.length === 1) {
    ctx.fillStyle = stroke;
    ctx.beginPath();
    ctx.arc(projected[0].x, projected[0].y, strokeWidth, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  const drawPath = (from: number, to: number) => {
    ctx.beginPath();
    ctx.moveTo(projected[from].x, projected[from].y);
    if (to - from === 1) {
      ctx.lineTo(projected[to].x, projected[to].y);
      return;
    }
    for (let i = from + 1; i < to; i += 1) {
      const current = projected[i];
      const next = projected[i + 1];
      const midX = (current.x + next.x) / 2;
      const midY = (current.y + next.y) / 2;
      ctx.quadraticCurveTo(current.x, current.y, midX, midY);
    }
    ctx.lineTo(projected[to].x, projected[to].y);
  };

  const clampedProgress =
    progress === null || progress === undefined ? 1 : Math.max(0, Math.min(1, progress));

  // 底纹路径：让回放时未走完的路仍然可见
  ctx.strokeStyle = `${stroke}2E`;
  ctx.lineWidth = Math.max(2, strokeWidth - 1);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  drawPath(0, projected.length - 1);
  ctx.stroke();

  const endIndex = Math.max(0, Math.floor((projected.length - 1) * clampedProgress));
  ctx.strokeStyle = stroke;
  ctx.lineWidth = strokeWidth;
  drawPath(0, endIndex);
  ctx.stroke();

  if (nodes) {
    const start = projected[0];
    const end = projected[endIndex];
    ctx.fillStyle = "#F4F0E6";
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(start.x, start.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = stroke;
    ctx.beginPath();
    ctx.arc(end.x, end.y, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#F4F0E6";
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  if (progress !== null && progress !== undefined) {
    const current = projected[endIndex];
    ctx.fillStyle = "#C46A3F";
    ctx.beginPath();
    ctx.arc(current.x, current.y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#FFFCF4";
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
}

/** 按累计路程比例取一个插值坐标，用于回放。 */
export function pointAtProgress(points: TrackPoint[], progress: number): TrackPoint | null {
  if (points.length === 0) return null;
  if (points.length === 1) return points[0];
  const clamped = Math.max(0, Math.min(1, progress));
  const segments: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const d = haversine(points[i - 1], points[i]);
    segments.push(d);
    total += d;
  }
  if (total <= 0) return points[Math.floor(clamped * (points.length - 1))];
  let target = total * clamped;
  for (let i = 0; i < segments.length; i += 1) {
    if (target <= segments[i] || i === segments.length - 1) {
      const ratio = segments[i] > 0 ? target / segments[i] : 0;
      const a = points[i];
      const b = points[i + 1];
      return {
        ...a,
        lat: a.lat + (b.lat - a.lat) * ratio,
        lon: a.lon + (b.lon - a.lon) * ratio,
        ele:
          typeof a.ele === "number" && typeof b.ele === "number"
            ? a.ele + (b.ele - a.ele) * ratio
            : a.ele,
        ts: Math.round(a.ts + (b.ts - a.ts) * ratio),
      };
    }
    target -= segments[i];
  }
  return points[points.length - 1];
}
