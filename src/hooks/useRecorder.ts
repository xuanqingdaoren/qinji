import { useCallback, useEffect, useRef, useState } from "react";
import {
  checkPermissions,
  clearWatch,
  requestPermissions,
  watchPosition,
} from "@tauri-apps/plugin-geolocation";
import { api, inTauri } from "../lib/api";
import { matchPointsToRoads, type LngLat } from "../lib/mapMatch";
import { haversine } from "../lib/route";
import type { Activity, Track, TrackPoint, TrackSnapshot, TrackSummary } from "../types";

type RecorderStatus = "idle" | "starting" | "recording" | "paused" | "finishing";
type GpsState = "unknown" | "good" | "weak" | "off";

/** 不同运动方式的 GPS 定位间隔（毫秒） */
export const SAMPLING_MS: Record<Activity, number> = {
  walk: 10000,
  bike: 5000,
  moto: 2000,
  drive: 2000,
};

const ACTIVITY_LABEL: Record<Activity, string> = {
  walk: "步行",
  bike: "骑行",
  moto: "摩托",
  drive: "驾车",
};

export function samplingIntervalMs(activity: Activity): number {
  return SAMPLING_MS[activity] ?? 10000;
}

/** 地图匹配分块大小与相邻块重叠点数（OSRM 单次最多 100 个点） */
const MATCH_CHUNK = 100;
const MATCH_STEP = 99;
const PARTIAL_MATCH_DELAY_MS: Record<Activity, number> = {
  walk: 20000,
  bike: 15000,
  moto: 12000,
  drive: 10000,
};

interface MatchState {
  chunks: Map<number, LngLat[]>;
  partial: { start: number; coords: LngLat[] | null; matchedCount: number } | null;
  timer: number | null;
  chain: Promise<void>;
  generation: number;
  matchedAny: boolean;
  lastMatchedCount: number;
  controller: AbortController | null;
}

function completedChunkCount(pointCount: number): number {
  if (pointCount < MATCH_CHUNK) return 0;
  return Math.floor((pointCount - MATCH_CHUNK) / MATCH_STEP) + 1;
}

function rawCoords(points: TrackPoint[]): LngLat[] {
  return points.map((point) => [point.lon, point.lat] as LngLat);
}

/** 合并已匹配的完整块与当前尾段，得到用于绘制的贴路折线。 */
function buildMatchedGeometry(points: TrackPoint[], state: MatchState): LngLat[] | null {
  if (points.length < 2) return null;
  const coords: LngLat[] = [];
  const append = (list: LngLat[]) => {
    for (const point of list) {
      const previous = coords[coords.length - 1];
      if (previous && previous[0] === point[0] && previous[1] === point[1]) continue;
      coords.push(point);
    }
  };
  const completed = completedChunkCount(points.length);
  for (let c = 0; c < completed; c += 1) {
    const chunk = state.chunks.get(c);
    if (chunk) {
      append(chunk);
    } else {
      append(rawCoords(points.slice(c * MATCH_STEP, c * MATCH_STEP + MATCH_CHUNK)));
    }
  }
  const start = completed * MATCH_STEP;
  if (start < points.length) {
    if (state.partial && state.partial.start === start && state.partial.coords) {
      append(state.partial.coords);
      // 匹配完成后新采集的点还没有参与吸附，直接补在末尾，保证实时路线始终跟到当前位置
      const covered = Math.min(points.length, state.partial.matchedCount);
      if (covered < points.length) {
        append(rawCoords(points.slice(covered)));
      }
    } else {
      append(rawCoords(points.slice(start)));
    }
  }
  return coords.length >= 2 ? coords : null;
}

const DEMO_LOOP: Array<[number, number]> = [
  [34.2186, 108.9634],
  [34.2196, 108.9648],
  [34.2192, 108.9662],
  [34.2179, 108.9666],
  [34.2171, 108.9651],
  [34.2176, 108.9637],
  [34.2186, 108.9634],
];

function buildDemoPath(steps: number): Array<[number, number]> {
  const result: Array<[number, number]> = [];
  const segments = DEMO_LOOP.length - 1;
  for (let i = 0; i < steps; i += 1) {
    const progress = (i / steps) * segments;
    const index = Math.min(segments - 1, Math.floor(progress));
    const ratio = progress - index;
    const a = DEMO_LOOP[index];
    const b = DEMO_LOOP[index + 1];
    result.push([a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio]);
  }
  return result;
}

const DEMO_PATH = buildDemoPath(720);

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "记录时发生了未知错误";
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function bearingBetween(a: TrackPoint, b: TrackPoint): number {
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/**
 * 补齐 GPS 可能缺失的海拔与速度：
 * 海拔沿用上一个有效值，速度用相邻两点的距离/时间补算。
 */
function enrichPoint(point: TrackPoint, last?: TrackPoint): TrackPoint {
  const ele = finiteNumber(point.ele) ?? finiteNumber(last?.ele) ?? null;
  const reported = finiteNumber(point.speed);
  const seconds = last ? (point.ts - last.ts) / 1000 : 0;
  const computed =
    last && seconds > 0 && seconds <= 30
      ? haversine(last, point) / seconds
      : null;
  const speed = reported !== null ? reported : computed;
  const heading =
    finiteNumber(point.heading) ?? (last ? bearingBetween(last, point) : null);
  return {
    ...point,
    ele,
    speed: speed !== null && speed >= 0 && speed < 90 ? speed : null,
    heading,
  };
}

function snapshotFromTrack(track: Track): TrackSnapshot {
  return {
    id: track.id,
    startedAt: track.startedAt,
    distanceM: track.distanceM,
    durationS: track.durationS,
    movingDurationS: track.movingDurationS,
    avgSpeed: track.avgSpeed,
    maxSpeed: track.maxSpeed,
    elevationGain: track.elevationGain,
    pointCount: track.pointCount,
    pausedMs: track.pausedMs,
    pausedAt: track.pausedAt,
    lastPoint: track.points[track.points.length - 1] ?? null,
  };
}

export interface RecorderApi {
  status: RecorderStatus;
  points: TrackPoint[];
  snapshot: TrackSnapshot | null;
  routeGeometry: LngLat[] | null;
  elapsedS: number;
  error: string | null;
  gps: GpsState;
  demo: boolean;
  activeTrack: Track | null;
  start: (activity: Activity) => Promise<void>;
  startDemo: (activity: Activity) => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  finish: () => Promise<TrackSummary | null>;
  discard: () => Promise<void>;
  resumeActive: () => Promise<void>;
  discardActive: () => Promise<void>;
  clearError: () => void;
}

export function useRecorder(): RecorderApi {
  const [status, setStatus] = useState<RecorderStatus>("idle");
  const [points, setPoints] = useState<TrackPoint[]>([]);
  const [snapshot, setSnapshot] = useState<TrackSnapshot | null>(null);
  const [routeGeometry, setRouteGeometry] = useState<LngLat[] | null>(null);
  const [elapsedS, setElapsedS] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [gps, setGps] = useState<GpsState>("unknown");
  const [demo, setDemo] = useState(false);
  const [activeTrack, setActiveTrack] = useState<Track | null>(null);

  const statusRef = useRef<RecorderStatus>("idle");
  const trackIdRef = useRef<string | null>(null);
  const activityRef = useRef<Activity>("walk");
  const watchKindRef = useRef<"tauri" | "web" | "demo" | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const demoIndexRef = useRef(0);
  const demoIntervalRef = useRef<number | null>(null);
  const flushTimerRef = useRef<number | null>(null);
  const bufferRef = useRef<TrackPoint[]>([]);
  const pointsRef = useRef<TrackPoint[]>([]);
  const startedAtRef = useRef(0);
  const pausedMsRef = useRef(0);
  const pausedSinceRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const matchRef = useRef<MatchState>({
    chunks: new Map(),
    partial: null,
    timer: null,
    chain: Promise.resolve(),
    generation: 0,
    matchedAny: false,
    lastMatchedCount: 0,
    controller: null,
  });

  statusRef.current = status;

  const setPointsSafe = (next: TrackPoint[]) => {
    pointsRef.current = next;
    if (mountedRef.current) setPoints(next);
  };

  const clearMatchTimer = () => {
    const state = matchRef.current;
    if (state.timer !== null) {
      window.clearTimeout(state.timer);
      state.timer = null;
    }
  };

  const resetMatching = useCallback(() => {
    const state = matchRef.current;
    state.generation += 1;
    clearMatchTimer();
    state.controller?.abort();
    state.controller = null;
    state.chunks = new Map();
    state.partial = null;
    state.matchedAny = false;
    state.lastMatchedCount = 0;
    state.chain = Promise.resolve();
    if (mountedRef.current) setRouteGeometry(null);
  }, []);

  /** 串行执行 OSRM 地图匹配；final=true 时补齐所有未匹配分块并用于保存。 */
  const runMatching = useCallback((final: boolean): Promise<LngLat[] | null> => {
    const state = matchRef.current;
    const gen = state.generation;
    const task = state.chain.then(async () => {
      if (state.generation !== gen) return null;
      const currentPoints = pointsRef.current;
      if (currentPoints.length < 3) return null;
      const activity = activityRef.current;
      if (!state.controller) {
        state.controller = new AbortController();
      }
      const signal = state.controller.signal;
      const completed = completedChunkCount(currentPoints.length);
      for (let c = 0; c < completed; c += 1) {
        if (state.generation !== gen) return null;
        if (state.chunks.has(c)) continue;
        const slice = currentPoints.slice(c * MATCH_STEP, c * MATCH_STEP + MATCH_CHUNK);
        const matched = await matchPointsToRoads(slice, activity, signal);
        if (state.generation !== gen) return null;
        if (matched) {
          state.chunks.set(c, matched);
          state.matchedAny = true;
        } else if (final) {
          state.chunks.set(c, rawCoords(slice));
        } else {
          break;
        }
      }
      const start = completed * MATCH_STEP;
      const tail = currentPoints.slice(start);
      if (tail.length >= 3) {
        const matched = await matchPointsToRoads(tail, activity, signal);
        if (state.generation !== gen) return null;
        if (matched) {
          state.partial = { start, coords: matched, matchedCount: currentPoints.length };
          state.matchedAny = true;
        } else if (final || !state.partial || state.partial.start !== start) {
          state.partial = { start, coords: null, matchedCount: currentPoints.length };
        }
      } else {
        state.partial = { start, coords: null, matchedCount: currentPoints.length };
      }
      if (state.generation !== gen) return null;
      state.lastMatchedCount = currentPoints.length;
      const geometry = buildMatchedGeometry(currentPoints, state);
      if (mountedRef.current) setRouteGeometry(geometry);
      return geometry;
    });
    state.chain = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }, []);

  const scheduleMatching = useCallback(() => {
    const state = matchRef.current;
    if (statusRef.current !== "recording") return;
    if (state.timer !== null) return;
    const delay = PARTIAL_MATCH_DELAY_MS[activityRef.current] ?? 15000;
    state.timer = window.setTimeout(() => {
      state.timer = null;
      if (statusRef.current !== "recording") return;
      if (pointsRef.current.length === state.lastMatchedCount) return;
      if (pointsRef.current.length < 3) return;
      void runMatching(false).catch(() => undefined);
    }, delay);
  }, [runMatching]);

  const flush = useCallback(async () => {
    const id = trackIdRef.current;
    if (!id) return;
    const batch = bufferRef.current.splice(0, bufferRef.current.length);
    if (batch.length === 0) return;
    try {
      const next = await api.appendPoints(id, batch);
      if (mountedRef.current) setSnapshot(next);
    } catch (err) {
      bufferRef.current = [...batch, ...bufferRef.current];
      if (mountedRef.current) setError(messageOf(err));
    }
  }, []);

  const pushPoint = useCallback(
    (point: TrackPoint) => {
      const current = pointsRef.current;
      const last = current[current.length - 1];
      const enriched = enrichPoint(point, last);
      if (last && enriched.ts <= last.ts) return;
      if (enriched.accuracy && enriched.accuracy > 120) return;
      const next = [...current, enriched];
      setPointsSafe(next);
      // 已有贴路结果时立即刷新折线：已匹配部分保持贴路，新点先按原始坐标接到末尾
      const matchState = matchRef.current;
      if (matchState.matchedAny) {
        const liveGeometry = buildMatchedGeometry(next, matchState);
        if (liveGeometry && mountedRef.current) setRouteGeometry(liveGeometry);
      }
      bufferRef.current.push(enriched);
      if (enriched.accuracy !== null && enriched.accuracy !== undefined) {
        if (enriched.accuracy <= 25) setGps("good");
        else if (enriched.accuracy <= 65) setGps("weak");
        else setGps("off");
      }
      // 立即落库，避免锁屏或进程被回收时丢失已采集的定位点
      void flush();
      scheduleMatching();
    },
    [flush, scheduleMatching],
  );

  const stopWatch = useCallback(async () => {
    const kind = watchKindRef.current;
    const id = watchIdRef.current;
    watchKindRef.current = null;
    watchIdRef.current = null;
    if (kind === "demo") {
      if (demoIntervalRef.current !== null) {
        window.clearInterval(demoIntervalRef.current);
        demoIntervalRef.current = null;
      }
      return;
    }
    if (kind === "tauri") {
      if (id !== null) {
        try {
          await clearWatch(id);
        } catch {
          // 已停止的监听忽略
        }
      }
      try {
        await api.stopTrackingBg();
      } catch {
        // 后台服务未启动时忽略
      }
      return;
    }
    if (kind === "web" && id !== null) {
      navigator.geolocation.clearWatch(id);
    }
  }, []);

  const startBrowserWatch = useCallback(() => {
    if (!navigator.geolocation) {
      throw new Error("当前环境不支持定位，请导入 GPX 或使用演示记录");
    }
    const id = navigator.geolocation.watchPosition(
      (position) => {
        const coords = position.coords;
        pushPoint({
          lat: coords.latitude,
          lon: coords.longitude,
          ele: coords.altitude,
          ts: Math.round(position.timestamp || Date.now()),
          speed: coords.speed,
          accuracy: coords.accuracy,
        });
      },
      (err) => {
        setGps("off");
        setError(
          err.code === err.PERMISSION_DENIED
            ? "浏览器定位权限被拒绝，可使用演示记录或导入 GPX"
            : "暂时拿不到定位信号，请到空旷处试试",
        );
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
    watchKindRef.current = "web";
    watchIdRef.current = id;
  }, [pushPoint]);

  const startDeviceWatch = useCallback(async () => {
    if (!inTauri) {
      startBrowserWatch();
      return;
    }
    const current = await checkPermissions();
    let permission = current.location;
    if (permission !== "granted") {
      const requested = await requestPermissions(["location"]);
      permission = requested.location;
    }
    if (permission !== "granted") {
      throw new Error("未获得定位权限，请在系统设置中允许秦迹使用位置");
    }
    const activity = activityRef.current;
    const interval = samplingIntervalMs(activity);
    // Android 端插件会把 timeout 当作原生定位间隔，这里按运动类型设置采样频率
    const id = await watchPosition(
      { enableHighAccuracy: true, timeout: interval, maximumAge: 0 },
      (position, watchError) => {
        if (watchError || !position) {
          setGps("off");
          setError("暂时拿不到定位信号，请到空旷处试试");
          return;
        }
        const coords = position.coords;
        const raw = Number(position.timestamp);
        const ts = Number.isFinite(raw) && raw > 0 ? (raw < 1e12 ? raw * 1000 : raw) : Date.now();
        pushPoint({
          lat: coords.latitude,
          lon: coords.longitude,
          ele: coords.altitude,
          ts: Math.round(ts),
          speed: coords.speed,
          accuracy: coords.accuracy,
        });
      },
    );
    watchKindRef.current = "tauri";
    watchIdRef.current = id;
    try {
      await api.startTrackingBg(ACTIVITY_LABEL[activity] ?? "轨迹记录");
    } catch {
      // 后台保活失败不阻断前台记录
    }
  }, [pushPoint, startBrowserWatch]);

  const startDemoInterval = useCallback(() => {
    demoIndexRef.current = 0;
    demoIntervalRef.current = window.setInterval(() => {
      const index = demoIndexRef.current;
      const [lat, lon] = DEMO_PATH[index % DEMO_PATH.length];
      demoIndexRef.current = index + 1;
      const last = pointsRef.current[pointsRef.current.length - 1];
      pushPoint({
        lat: lat + (Math.random() - 0.5) * 0.00002,
        lon: lon + (Math.random() - 0.5) * 0.00002,
        ele: 405 + Math.sin(index / 24) * 6,
        ts: last ? last.ts + 1000 : Date.now(),
        speed: 1.4,
        accuracy: 5,
      });
      setGps("good");
    }, 1000);
    watchKindRef.current = "demo";
    watchIdRef.current = null;
  }, [pushPoint]);

  const beginSession = useCallback(
    async (activity: Activity, useDemo: boolean) => {
      if (statusRef.current !== "idle") return;
      setStatus("starting");
      statusRef.current = "starting";
      setError(null);
      setGps("unknown");
      resetMatching();
      setPointsSafe([]);
      setSnapshot(null);
      setElapsedS(0);
      setDemo(useDemo);
      activityRef.current = activity;
      pausedMsRef.current = 0;
      pausedSinceRef.current = null;
      try {
        const summary = await api.createTrack(activity);
        trackIdRef.current = summary.id;
        startedAtRef.current = summary.startedAt;
        setStatus("recording");
        statusRef.current = "recording";
        if (useDemo) startDemoInterval();
        else await startDeviceWatch();
      } catch (err) {
        setError(messageOf(err));
        if (trackIdRef.current) {
          try {
            const pausedSnapshot = await api.pauseTrack(trackIdRef.current);
            pausedMsRef.current = pausedSnapshot.pausedMs;
            pausedSinceRef.current = Date.now();
            setSnapshot(pausedSnapshot);
          } catch {
            pausedSinceRef.current = Date.now();
          }
        }
        setStatus("paused");
        statusRef.current = "paused";
        setDemo(true);
      }
    },
    [resetMatching, startDemoInterval, startDeviceWatch],
  );

  const start = useCallback(
    (activity: Activity) => beginSession(activity, false),
    [beginSession],
  );

  const startDemo = useCallback(
    async (activity: Activity) => {
      if (statusRef.current === "idle") {
        await beginSession(activity, true);
        return;
      }
      // 已有会话但定位失败时，直接切换到演示轨迹
      await stopWatch();
      setError(null);
      setDemo(true);
      if (trackIdRef.current) {
        try {
          const next = await api.resumeTrack(trackIdRef.current);
          pausedMsRef.current = next.pausedMs;
          pausedSinceRef.current = null;
          setSnapshot(next);
        } catch {
          // 恢复失败时继续使用现有会话
        }
      }
      setStatus("recording");
      statusRef.current = "recording";
      startDemoInterval();
    },
    [beginSession, startDemoInterval, stopWatch],
  );

  const pause = useCallback(async () => {
    if (!trackIdRef.current || statusRef.current !== "recording") return;
    await stopWatch();
    pausedSinceRef.current = Date.now();
    try {
      const next = await api.pauseTrack(trackIdRef.current);
      pausedMsRef.current = next.pausedMs;
      setSnapshot(next);
    } catch (err) {
      setError(messageOf(err));
    }
    setStatus("paused");
    statusRef.current = "paused";
  }, [stopWatch]);

  const resume = useCallback(async () => {
    if (!trackIdRef.current) return;
    try {
      const next = await api.resumeTrack(trackIdRef.current);
      pausedMsRef.current = next.pausedMs;
      pausedSinceRef.current = null;
      setSnapshot(next);
      setStatus("recording");
      statusRef.current = "recording";
      if (demo) startDemoInterval();
      else await startDeviceWatch();
      setError(null);
    } catch (err) {
      setError(messageOf(err));
    }
  }, [demo, startDemoInterval, startDeviceWatch]);

  const finish = useCallback(async () => {
    const id = trackIdRef.current;
    if (!id) return null;
    setStatus("finishing");
    statusRef.current = "finishing";
    clearMatchTimer();
    await stopWatch();
    await flush();
    // 结束前对整条轨迹做一次完整地图匹配，让保存后的路线贴合街道；
    // 最多等待 6 秒，超时立即中止并使用已匹配部分与原始点回退，避免保存卡住。
    let finalGeometry: LngLat[] | null = null;
    const finalState = matchRef.current;
    const matchGuard = window.setTimeout(() => {
      matchRef.current.controller?.abort();
    }, 6000);
    try {
      finalGeometry = await runMatching(true);
    } catch {
      finalGeometry = null;
    } finally {
      window.clearTimeout(matchGuard);
    }
    if (finalGeometry && finalGeometry.length >= 2 && finalState.matchedAny) {
      try {
        await api.setRouteGeometry(id, JSON.stringify(finalGeometry));
      } catch {
        // 路线吸附结果保存失败时继续保留原始轨迹
      }
    }
    try {
      const summary = await api.finishTrack(id);
      if (flushTimerRef.current !== null) {
        window.clearInterval(flushTimerRef.current);
        flushTimerRef.current = null;
      }
      trackIdRef.current = null;
      bufferRef.current = [];
      startedAtRef.current = 0;
      pausedMsRef.current = 0;
      pausedSinceRef.current = null;
      resetMatching();
      setPointsSafe([]);
      setSnapshot(null);
      setElapsedS(0);
      setStatus("idle");
      statusRef.current = "idle";
      setDemo(false);
      setGps("unknown");
      return summary;
    } catch (err) {
      setError(messageOf(err));
      setStatus("paused");
      statusRef.current = "paused";
      return null;
    }
  }, [flush, resetMatching, runMatching, stopWatch]);

  const discard = useCallback(async () => {
    const id = trackIdRef.current;
    await stopWatch();
    if (flushTimerRef.current !== null) {
      window.clearInterval(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    if (id) {
      try {
        await api.discardTrack(id);
      } catch {
        // 删除失败时保留界面提示即可
      }
    }
    trackIdRef.current = null;
    bufferRef.current = [];
    startedAtRef.current = 0;
    pausedMsRef.current = 0;
    pausedSinceRef.current = null;
    resetMatching();
    setPointsSafe([]);
    setSnapshot(null);
    setElapsedS(0);
    setStatus("idle");
    statusRef.current = "idle";
    setDemo(false);
    setError(null);
    setGps("unknown");
  }, [resetMatching, stopWatch]);

  const resumeActive = useCallback(async () => {
    if (!activeTrack) return;
    resetMatching();
    trackIdRef.current = activeTrack.id;
    startedAtRef.current = activeTrack.startedAt;
    pausedMsRef.current = activeTrack.pausedMs;
    pausedSinceRef.current = activeTrack.pausedAt;
    setPointsSafe(activeTrack.points);
    setSnapshot(snapshotFromTrack(activeTrack));
    setActiveTrack(null);
    setError(null);
    setDemo(false);
    const next = await api.resumeTrack(activeTrack.id);
    pausedMsRef.current = next.pausedMs;
    pausedSinceRef.current = null;
    setSnapshot(next);
    setStatus("recording");
    statusRef.current = "recording";
    if (flushTimerRef.current !== null) window.clearInterval(flushTimerRef.current);
    flushTimerRef.current = window.setInterval(() => void flush(), 3000);
    try {
      await startDeviceWatch();
    } catch (err) {
      setError(messageOf(err));
      setDemo(true);
    }
  }, [activeTrack, flush, resetMatching, startDeviceWatch]);

  const discardActive = useCallback(async () => {
    if (!activeTrack) return;
    try {
      await api.discardTrack(activeTrack.id);
    } catch {
      // 忽略
    }
    setActiveTrack(null);
  }, [activeTrack]);

  const clearError = useCallback(() => setError(null), []);

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    api
      .getActiveTrack()
      .then(async (track) => {
        if (!track || cancelled) return;
        try {
          const paused = await api.pauseTrack(track.id);
          const adopted: Track = {
            ...track,
            pausedAt: paused.pausedAt,
            pausedMs: paused.pausedMs,
            durationS: paused.durationS,
          };
          if (!cancelled) setActiveTrack(adopted);
        } catch {
          if (!cancelled) setActiveTrack(track);
        }
      })
      .catch(() => {
        // 首次启动没有活动轨迹时忽略
      });

    return () => {
      cancelled = true;
      mountedRef.current = false;
      void stopWatch();
      clearMatchTimer();
      matchRef.current.controller?.abort();
      if (flushTimerRef.current !== null) window.clearInterval(flushTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (status !== "recording" && status !== "paused" && status !== "finishing") return;
    const timer = window.setInterval(() => {
      if (startedAtRef.current === 0) return;
      const paused =
        pausedMsRef.current +
        (pausedSinceRef.current ? Math.max(0, Date.now() - pausedSinceRef.current) : 0);
      setElapsedS(Math.max(0, Math.round((Date.now() - startedAtRef.current - paused) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  useEffect(() => {
    if (!trackIdRef.current) return;
    if (flushTimerRef.current !== null) window.clearInterval(flushTimerRef.current);
    flushTimerRef.current = window.setInterval(() => void flush(), 3000);
    return () => {
      if (flushTimerRef.current !== null) {
        window.clearInterval(flushTimerRef.current);
        flushTimerRef.current = null;
      }
    };
  }, [flush, status]);

  return {
    status,
    points,
    snapshot,
    routeGeometry,
    elapsedS,
    error,
    gps,
    demo,
    activeTrack,
    start,
    startDemo,
    pause,
    resume,
    finish,
    discard,
    resumeActive,
    discardActive,
    clearError,
  };
}
