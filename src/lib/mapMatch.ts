import type { Activity, TrackPoint } from "../types";

export type LngLat = [number, number];

/** 每种出行方式对应的免费 OSRM 地图匹配服务，几何结果直接来自 OSM 道路网。 */
const MATCH_ENDPOINTS: Record<Activity, string[]> = {
  walk: ["https://routing.openstreetmap.de/routed-foot/match/v1/foot"],
  bike: ["https://routing.openstreetmap.de/routed-bike/match/v1/bike"],
  moto: [
    "https://routing.openstreetmap.de/routed-car/match/v1/driving",
    "https://router.project-osrm.org/match/v1/driving",
  ],
  drive: [
    "https://routing.openstreetmap.de/routed-car/match/v1/driving",
    "https://router.project-osrm.org/match/v1/driving",
  ],
};

const MAX_POINTS = 100;
const SEARCH_RADIUS_M = 40;

interface OsrmMatchResponse {
  code?: string;
  matchings?: Array<{
    geometry?: { coordinates?: Array<[number, number]> };
  }>;
}

async function requestMatch(
  endpoint: string,
  coords: string,
  radiuses: string,
  signal?: AbortSignal,
): Promise<LngLat[] | null> {
  const url = `${endpoint}/${coords}?geometries=geojson&overview=full&steps=false&radiuses=${radiuses}`;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4500);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    const data = (await response.json()) as OsrmMatchResponse;
    if (data.code !== "Ok" || !Array.isArray(data.matchings) || data.matchings.length === 0) {
      return null;
    }
    const geometry: LngLat[] = [];
    for (const matching of data.matchings) {
      const coordinates = matching.geometry?.coordinates;
      if (!Array.isArray(coordinates)) continue;
      for (const coordinate of coordinates) {
        if (!Array.isArray(coordinate) || coordinate.length < 2) continue;
        const lon = Number(coordinate[0]);
        const lat = Number(coordinate[1]);
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
        const previous = geometry[geometry.length - 1];
        if (previous && previous[0] === lon && previous[1] === lat) continue;
        geometry.push([lon, lat]);
      }
    }
    return geometry.length >= 2 ? geometry : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

/** 解析数据库中保存的贴路几何 JSON。 */
export function parseRouteGeometry(raw?: string | null): LngLat[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length < 2) return null;
    const coords: LngLat[] = [];
    for (const item of parsed) {
      if (!Array.isArray(item) || item.length < 2) continue;
      const lon = Number(item[0]);
      const lat = Number(item[1]);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      coords.push([lon, lat]);
    }
    return coords.length >= 2 ? coords : null;
  } catch {
    return null;
  }
}

/**
 * 对一段 GPS 点做 OSRM 地图匹配，返回贴合街道的密集折线坐标。
 * 最多处理 100 个点（调用方分块）；匹配失败或离线时返回 null。
 */
export async function matchPointsToRoads(
  points: TrackPoint[],
  activity: Activity,
  signal?: AbortSignal,
): Promise<LngLat[] | null> {
  if (points.length < 2) return null;
  const slice = points.length > MAX_POINTS ? points.slice(points.length - MAX_POINTS) : points;
  const coords = slice
    .map((point) => `${point.lon.toFixed(6)},${point.lat.toFixed(6)}`)
    .join(";");
  const radiuses = slice.map(() => SEARCH_RADIUS_M).join(";");
  for (const endpoint of MATCH_ENDPOINTS[activity]) {
    if (signal?.aborted) return null;
    const result = await requestMatch(endpoint, coords, radiuses, signal);
    if (result) return result;
  }
  return null;
}
