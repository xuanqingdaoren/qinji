import * as maplibregl from "maplibre-gl";

const DB_NAME = "qinji-offline-v2";
const STORE_NAME = "tiles";
const PROTOCOL = "qinji-offline";
// OSM 德国镜像提供免费无密钥的街景瓦片，z13-z17 均可用（Esri 街景无密钥时 z14+ 返回占位图）
const STREET_TILE_BASE = "https://tile.openstreetmap.de";
const APPROX_TILE_BYTES = 24 * 1024;
const REGIONS_KEY = "qinji.offline.regions.v1";

export type RegionLevel = "province" | "city" | "district";

export interface OfflineRegionRecord {
  adcode: string;
  name: string;
  level: RegionLevel;
  minZoom: number;
  maxZoom: number;
  tileCount: number;
  downloadedAt: number;
}

export interface OfflineTile {
  z: number;
  x: number;
  y: number;
}

export interface OfflineProgress {
  done: number;
  total: number;
  bytes: number;
  saved: number;
  failed: number;
}

export interface OfflineStats {
  count: number;
  bytes: number;
}

/** 每种行政区级别可选的最大缩放与瓦片数量上限（越小越省流量、越低清）。 */
export const REGION_LEVEL_CONFIG: Record<
  RegionLevel,
  { startZoom: number; maxZoom: number; cap: number }
> = {
  province: { startZoom: 7, maxZoom: 12, cap: 4000 },
  city: { startZoom: 8, maxZoom: 15, cap: 4000 },
  district: { startZoom: 10, maxZoom: 16, cap: 3500 },
};

function tileKey(tile: OfflineTile): string {
  return `${tile.z}/${tile.x}/${tile.y}`;
}

function upstreamUrl(tile: OfflineTile): string {
  return `${STREET_TILE_BASE}/${tile.z}/${tile.x}/${tile.y}.png`;
}

function lonToTileX(lon: number, z: number): number {
  const n = 2 ** z;
  return Math.floor(((lon + 180) / 360) * n);
}

function latToTileY(lat: number, z: number): number {
  const n = 2 ** z;
  const rad = (lat * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n,
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function tilesForZoom(
  bbox: [number, number, number, number],
  z: number,
): OfflineTile[] {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const n = 2 ** z;
  const xMin = clamp(lonToTileX(minLon, z), 0, n - 1);
  const xMax = clamp(lonToTileX(maxLon, z), 0, n - 1);
  const yMin = clamp(latToTileY(clamp(maxLat, -85.05, 85.05), z), 0, n - 1);
  const yMax = clamp(latToTileY(clamp(minLat, -85.05, 85.05), z), 0, n - 1);
  const tiles: OfflineTile[] = [];
  for (let x = xMin; x <= xMax; x += 1) {
    for (let y = yMin; y <= yMax; y += 1) {
      tiles.push({ z, x, y });
    }
  }
  return tiles;
}

export interface RegionPlan {
  minZoom: number;
  maxZoom: number;
  tiles: OfflineTile[];
  count: number;
  bytes: number;
}

/** 根据行政区边界框规划要下载的瓦片，自动降低最高层级以控制总量。 */
export function planRegionTiles(
  bbox: [number, number, number, number],
  level: RegionLevel,
): RegionPlan {
  const config = REGION_LEVEL_CONFIG[level];
  const cache = new Map<number, OfflineTile[]>();
  const tilesAt = (z: number): OfflineTile[] => {
    let tiles = cache.get(z);
    if (!tiles) {
      tiles = tilesForZoom(bbox, z);
      cache.set(z, tiles);
    }
    return tiles;
  };
  const totalUpTo = (maxZoom: number): number => {
    let total = 0;
    for (let z = config.startZoom; z <= maxZoom; z += 1) {
      total += tilesAt(z).length;
    }
    return total;
  };

  let maxZoom = config.maxZoom;
  while (maxZoom > config.startZoom && totalUpTo(maxZoom) > config.cap) {
    maxZoom -= 1;
  }
  const tiles: OfflineTile[] = [];
  for (let z = config.startZoom; z <= maxZoom; z += 1) {
    tiles.push(...tilesAt(z));
  }
  return {
    minZoom: config.startZoom,
    maxZoom,
    tiles,
    count: tiles.length,
    bytes: tiles.length * APPROX_TILE_BYTES,
  };
}

export function loadOfflineRegions(): OfflineRegionRecord[] {
  try {
    const raw = localStorage.getItem(REGIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as OfflineRegionRecord[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item.adcode === "string");
  } catch {
    return [];
  }
}

export function saveOfflineRegion(record: OfflineRegionRecord): void {
  try {
    const list = loadOfflineRegions().filter((item) => item.adcode !== record.adcode);
    list.unshift(record);
    localStorage.setItem(REGIONS_KEY, JSON.stringify(list.slice(0, 40)));
  } catch {
    // 忽略本地存储失败
  }
}

export function clearOfflineRegions(): void {
  try {
    localStorage.removeItem(REGIONS_KEY);
  } catch {
    // 忽略
  }
}

/** 离线图层应使用的缩放范围：取已下载区域覆盖范围，避免请求未下载层级导致空白。 */
export function getOfflineZoomRange(): { minZoom: number; maxZoom: number } {
  const list = loadOfflineRegions();
  if (list.length === 0) return { minZoom: 10, maxZoom: 16 };
  return {
    minZoom: Math.min(...list.map((item) => item.minZoom)),
    maxZoom: Math.max(...list.map((item) => item.maxZoom)),
  };
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("当前环境不支持离线地图存储"));
        return;
      }
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        dbPromise = null;
        reject(request.error ?? new Error("无法打开离线地图存储"));
      };
    });
  }
  return dbPromise;
}

function readTile(db: IDBDatabase, tile: OfflineTile): Promise<ArrayBuffer | null> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const request = tx.objectStore(STORE_NAME).get(tileKey(tile));
      request.onsuccess = () => resolve((request.result as ArrayBuffer | undefined) ?? null);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function writeTile(db: IDBDatabase, tile: OfflineTile, data: ArrayBuffer): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(data, tileKey(tile));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("写入离线瓦片失败"));
      tx.onabort = () => reject(tx.error ?? new Error("写入离线瓦片失败"));
    } catch (error) {
      reject(error);
    }
  });
}

export async function offlineStats(): Promise<OfflineStats> {
  try {
    const db = await openDb();
    return await new Promise<OfflineStats>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      let count = 0;
      let bytes = 0;
      const cursorRequest = store.openCursor();
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (cursor) {
          count += 1;
          const value = cursor.value as ArrayBuffer | undefined;
          bytes += value?.byteLength ?? 0;
          cursor.continue();
        } else {
          resolve({ count, bytes });
        }
      };
      cursorRequest.onerror = () => resolve({ count: 0, bytes: 0 });
    });
  } catch {
    return { count: 0, bytes: 0 };
  }
}

export async function hasOfflineTiles(): Promise<boolean> {
  const stats = await offlineStats();
  return stats.count > 0;
}

export async function clearOfflineTiles(): Promise<void> {
  clearOfflineRegions();
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("清除离线地图失败"));
    });
  } catch {
    // 忽略清理失败
  }
}

export interface DownloadOptions {
  signal?: AbortSignal;
  onProgress?: (progress: OfflineProgress) => void;
}

export interface DownloadResult {
  total: number;
  saved: number;
  failed: number;
  bytes: number;
}

export async function downloadTileList(
  tiles: OfflineTile[],
  options: DownloadOptions = {},
): Promise<DownloadResult> {
  const db = await openDb();
  const total = tiles.length;
  let nextIndex = 0;
  let done = 0;
  let saved = 0;
  let failed = 0;
  let bytes = 0;

  const worker = async () => {
    while (true) {
      if (options.signal?.aborted) return;
      const index = nextIndex;
      nextIndex += 1;
      if (index >= total) return;
      const tile = tiles[index];
      try {
        const cached = await readTile(db, tile);
        if (cached) {
          saved += 1;
          bytes += cached.byteLength;
        } else {
          const response = await fetch(upstreamUrl(tile), { signal: options.signal });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const data = await response.arrayBuffer();
          await writeTile(db, tile, data);
          saved += 1;
          bytes += data.byteLength;
        }
      } catch {
        if (options.signal?.aborted) return;
        failed += 1;
      }
      done += 1;
      options.onProgress?.({ done, total, bytes, saved, failed });
    }
  };

  await Promise.all([worker(), worker(), worker(), worker()]);
  return { total, saved, failed, bytes };
}

export function formatOfflineBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

let protocolRegistered = false;

/** 注册 qinji-offline:// 自定义协议，优先读取 IndexedDB 缓存瓦片，未命中再在线请求。 */
export function ensureOfflineProtocol(): void {
  if (protocolRegistered) return;
  protocolRegistered = true;
  maplibregl.addProtocol(PROTOCOL, async (params: { url: string }, abortController: AbortController) => {
    const match = new RegExp(`^${PROTOCOL}://tile/(\\d+)/(\\d+)/(\\d+)`).exec(params.url);
    if (!match) throw new Error("无效的离线瓦片地址");
    const tile: OfflineTile = {
      z: Number(match[1]),
      y: Number(match[2]),
      x: Number(match[3]),
    };
    try {
      const db = await openDb();
      const cached = await readTile(db, tile);
      if (cached) return { data: cached };
    } catch {
      // 读取缓存失败时尝试在线获取
    }
    const response = await fetch(upstreamUrl(tile), { signal: abortController.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.arrayBuffer();
    return { data };
  });
}
