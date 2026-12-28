import type { RegionLevel } from "./offline";

export interface RegionFeature {
  adcode: string;
  name: string;
  level: RegionLevel;
  /** [minLon, minLat, maxLon, maxLat] */
  bbox: [number, number, number, number];
  hasChildren: boolean;
}

const BASE = "https://geo.datav.aliyun.com/areas_v3/bound";

const cache = new Map<string, Promise<RegionFeature[]>>();

type BBox = [number, number, number, number];

function walkCoords(coords: unknown, bbox: BBox): void {
  if (!Array.isArray(coords)) return;
  if (typeof coords[0] === "number" && typeof coords[1] === "number") {
    const lon = coords[0] as number;
    const lat = coords[1] as number;
    if (lon < bbox[0]) bbox[0] = lon;
    if (lat < bbox[1]) bbox[1] = lat;
    if (lon > bbox[2]) bbox[2] = lon;
    if (lat > bbox[3]) bbox[3] = lat;
    return;
  }
  for (const item of coords) walkCoords(item, bbox);
}

interface RawFeature {
  properties?: {
    adcode?: number | string;
    name?: string;
    level?: string;
    childrenNum?: number;
  };
  geometry?: { coordinates?: unknown };
}

function normalizeLevel(raw: string | undefined): RegionLevel {
  if (raw === "province") return "province";
  if (raw === "city") return "city";
  return "district";
}

/** 加载某个行政区下的子级列表；adcode=100000 表示全国省级列表。 */
export function loadRegions(adcode: string | number): Promise<RegionFeature[]> {
  const key = String(adcode);
  const cached = cache.get(key);
  if (cached) return cached;
  const task = (async () => {
    try {
      const response = await fetch(`${BASE}/${key}_full.json`);
      if (!response.ok) return [];
      const data = (await response.json()) as { features?: RawFeature[] };
      const features = Array.isArray(data.features) ? data.features : [];
      const result: RegionFeature[] = [];
      for (const feature of features) {
        const props = feature.properties;
        if (!props || props.adcode === undefined || !props.name) continue;
        const bbox: BBox = [Infinity, Infinity, -Infinity, -Infinity];
        walkCoords(feature.geometry?.coordinates, bbox);
        if (!Number.isFinite(bbox[0]) || !Number.isFinite(bbox[1])) continue;
        const level = normalizeLevel(props.level);
        result.push({
          adcode: String(props.adcode),
          name: props.name,
          level,
          bbox,
          hasChildren: (props.childrenNum ?? 0) > 0,
        });
      }
      return result;
    } catch {
      cache.delete(key);
      return [];
    }
  })();
  cache.set(key, task);
  return task;
}
