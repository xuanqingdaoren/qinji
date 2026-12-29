import MapStylePicker from "./MapStylePicker";
import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  checkPermissions,
  getCurrentPosition,
  requestPermissions,
} from "@tauri-apps/plugin-geolocation";
import type { Activity, TrackAnnotation, TrackPoint } from "../types";
import { drawRouteOnCanvas } from "../lib/route";
import { ensureOfflineProtocol, hasOfflineTiles } from "../lib/offline";
import type { LngLat } from "../lib/mapMatch";
import { inTauri } from "../lib/api";
import { getPrefs } from "../lib/prefs";
import { setActiveMap } from "../lib/mapRef";
import {
  dynastyBounds,
  dynastyLabel,
  outlineColorFor,
  pointInDynasty,
  resolveMapStyle,
  setHistoryDynasty,
  setMapStyle,
  styleLabel,
  useHistoryDynasty,
  useMapStyle,
  type HistoryDynasty,
  type MapStyleId,
} from "../lib/mapStyles";

// Vite 打包后 MapLibre 无法自动推断 worker 路径，显式指定。
maplibregl.setWorkerUrl(maplibreWorkerUrl);

interface MapViewProps {
  points: TrackPoint[];
  mode?: "live" | "detail";
  progress?: number | null;
  stroke?: string;
  showBadge?: boolean;
  className?: string;
  emptyText?: string;
  activity?: Activity;
  annotations?: TrackAnnotation[];
  /** 贴路几何（地图匹配结果），存在时优先用它绘制路线 */
  routeGeometry?: LngLat[] | null;
  /** 记录轨迹时：断网且本地有离线瓦片则自动切换离线图层 */
  autoOffline?: boolean;
  /** 递增后重新定位到自身位置（点击开始记录时触发） */
  centerSignal?: number;
}

const NO_ANNOTATIONS: TrackAnnotation[] = [];

const DEFAULT_CENTER: [number, number] = [108.9531, 34.2655];

type RouteFeatureCollection = {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    properties: Record<string, never>;
    geometry: { type: "LineString"; coordinates: number[][] };
  }>;
};

function emptyRoute(): RouteFeatureCollection {
  return { type: "FeatureCollection", features: [] };
}

/** 离线图层在线/断网使用不同瓦片源，需要按网络状态区分已应用样式。 */
function styleKey(id: MapStyleId, dynasty: HistoryDynasty, online: boolean): string {
  return id === "offline" ? `offline:${online ? "online" : "cached"}` : `${id}:${dynasty}`;
}

function geoDistance(a: LngLat, b: LngLat): number {
  const lat1 = (a[1] * Math.PI) / 180;
  const lat2 = (b[1] * Math.PI) / 180;
  const dLat = ((b[1] - a[1]) * Math.PI) / 180;
  const dLon = ((b[0] - a[0]) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 按累计路程截取折线前 progress 比例的部分，用于回放时逐段绘制路线。 */
function sliceCoordinates(coords: LngLat[], progress: number): LngLat[] {
  if (coords.length < 2) return coords.slice();
  const clamped = Math.max(0, Math.min(1, progress));
  const segments: number[] = [];
  let total = 0;
  for (let i = 1; i < coords.length; i += 1) {
    const d = geoDistance(coords[i - 1], coords[i]);
    segments.push(d);
    total += d;
  }
  if (total <= 0) {
    const index = Math.min(
      coords.length - 1,
      Math.max(0, Math.floor(clamped * (coords.length - 1))),
    );
    return coords.slice(0, index + 1);
  }
  let target = total * clamped;
  const result: LngLat[] = [coords[0]];
  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i];
    if (clamped > 0 && (target >= segment || i === segments.length - 1)) {
      result.push(coords[i + 1]);
      target -= segment;
    } else {
      const ratio = segment > 0 ? Math.max(0, target / segment) : 0;
      const a = coords[i];
      const b = coords[i + 1];
      result.push([a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio]);
      break;
    }
  }
  return result;
}

function lineData(coords: LngLat[]): RouteFeatureCollection {
  if (coords.length < 2) return emptyRoute();
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: {},
        geometry: { type: "LineString", coordinates: coords },
      },
    ],
  };
}

function makeNode(className: string): HTMLDivElement {
  const element = document.createElement("div");
  element.className = `map-node ${className}`;
  return element;
}

const ACTIVITY_PATHS: Record<Activity, string> = {
  walk: '<circle cx="13" cy="4.6" r="2.1"/><path d="M11 9.3l2.2 2.9-1.8 3.1-1.4 4.3"/><path d="M13.2 12.2l3.2 1.9 1.3 3.7"/><path d="M9.8 12.4L7 14.2l-.7 3.8"/>',
  bike: '<circle cx="5.6" cy="17" r="3.2"/><circle cx="18.4" cy="17" r="3.2"/><path d="M8.6 17l3.2-6.2h3.4L18.4 17"/><path d="M11.8 10.8L10 6.8H8.2"/><path d="M9.4 6.8h3.6"/><path d="M15.2 10.8l1.6-4"/>',
  moto: '<circle cx="5.4" cy="16.8" r="3.1"/><circle cx="18.6" cy="16.8" r="3.1"/><path d="M8.5 16.8h5.2l2.2-5.4h2.7"/><path d="M13.7 11.4L11 8.2H8.6"/><path d="M15.9 8.2h3"/>',
  drive: '<path d="M4 15.4l1.4-4.2A2 2 0 017.3 9.8h9.4a2 2 0 011.9 1.4L20 15.4"/><path d="M3.4 15.4h17.2v2.5H3.4z"/><circle cx="7" cy="18.6" r="1.5"/><circle cx="17" cy="18.6" r="1.5"/><path d="M7 12.6h10"/>',
};

function activitySvg(activity: Activity): string {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ACTIVITY_PATHS[activity]}</svg>`;
}

function makeMeNode(activity: Activity): HTMLDivElement {
  const element = document.createElement("div");
  element.className = "map-me";
  element.dataset.activity = activity;
  element.innerHTML = `
    <span class="map-me-heading">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l7 11h-4v9H9v-9H5z" fill="currentColor"/></svg>
    </span>
    <span class="map-me-icon">${activitySvg(activity)}</span>
  `;
  return element;
}

function updateMeMarker(
  marker: maplibregl.Marker,
  activity: Activity,
  heading: number,
): void {
  const element = marker.getElement();
  if (element.dataset.activity !== activity) {
    element.dataset.activity = activity;
    const icon = element.querySelector(".map-me-icon");
    if (icon) icon.innerHTML = activitySvg(activity);
  }
  const arrow = element.querySelector(".map-me-heading") as HTMLElement | null;
  if (arrow) arrow.style.transform = `rotate(${heading}deg)`;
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

/** 获取设备当前位置：Tauri 端走原生定位插件，Web 端回退浏览器定位。 */
async function fetchCurrentPosition(): Promise<LngLat> {
  if (inTauri) {
    const current = await checkPermissions();
    let permission = current.location;
    if (permission !== "granted") {
      const requested = await requestPermissions(["location"]);
      permission = requested.location;
    }
    if (permission !== "granted") {
      throw new Error("location permission denied");
    }
    const position = await Promise.race([
      getCurrentPosition({
        enableHighAccuracy: true,
        timeout: 8000,
        maximumAge: 1000,
      }),
      new Promise<never>((_, reject) => {
        window.setTimeout(() => reject(new Error("location timeout")), 9000);
      }),
    ]);
    return [position.coords.longitude, position.coords.latitude];
  }
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("geolocation unavailable"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve([position.coords.longitude, position.coords.latitude]),
      (err) => reject(err),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 1000 },
    );
  });
}

function makeSelfNode(): HTMLDivElement {
  const element = document.createElement("div");
  element.className = "map-self";
  element.innerHTML = '<span class="map-self-pulse"></span><span class="map-self-dot"></span>';
  return element;
}

function makeAnnotationNode(photo: string): HTMLDivElement {
  const element = document.createElement("div");
  element.className = "map-annotation";
  const image = document.createElement("img");
  image.src = photo;
  image.alt = "";
  element.appendChild(image);
  return element;
}

export default function MapView({
  points,
  mode = "live",
  progress = null,
  stroke = "#2E6B4F",
  showBadge = true,
  className = "",
  emptyText = "等待定位…",
  activity = "walk",
  annotations = NO_ANNOTATIONS,
  routeGeometry = null,
  autoOffline = false,
  centerSignal = 0,
}: MapViewProps) {
  const styleId = useMapStyle();
  const dynasty = useHistoryDynasty();
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const startMarkerRef = useRef<maplibregl.Marker | null>(null);
  const endMarkerRef = useRef<maplibregl.Marker | null>(null);
  const meMarkerRef = useRef<maplibregl.Marker | null>(null);
  const selfMarkerRef = useRef<maplibregl.Marker | null>(null);
  const lastSelfCoordRef = useRef<LngLat | null>(null);
  const locateSeqRef = useRef(0);
  const initialCenteredRef = useRef(false);
  const lastCenterSignalRef = useRef(centerSignal);
  const replayMarkerRef = useRef<maplibregl.Marker | null>(null);
  const annotationMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const fittedRef = useRef(false);
  const zoomedRef = useRef(false);
  const pointsRef = useRef(points);
  const progressRef = useRef(progress);
  const strokeRef = useRef(stroke);
  const activityRef = useRef(activity);
  const routeGeometryRef = useRef(routeGeometry);
  const styleIdRef = useRef(styleId);
  const dynastyRef = useRef(dynasty);
  const pendingFitRef = useRef<HistoryDynasty | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const outlineRef = useRef(outlineColorFor(styleId));
  const lastRouteInputsRef = useRef<{
    points: TrackPoint[];
    geometry: LngLat[] | null;
  } | null>(null);
  const replayModeRef = useRef<boolean | null>(null);
  const applyRef = useRef<() => void>(() => undefined);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [selfLocated, setSelfLocated] = useState(false);
  const [online, setOnline] = useState(
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const appliedKeyRef = useRef<string>(
    styleKey(
      styleId,
      dynasty,
      typeof navigator === "undefined" ? true : navigator.onLine,
    ),
  );
  const autoOfflinePrevRef = useRef<MapStyleId | null>(null);

  pointsRef.current = points;
  progressRef.current = progress;
  strokeRef.current = stroke;
  activityRef.current = activity;
  routeGeometryRef.current = routeGeometry;
  styleIdRef.current = styleId;
  dynastyRef.current = dynasty;
  outlineRef.current = outlineColorFor(styleId);

  const showNotice = (message: string) => {
    setNotice(message);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 3200);
  };

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  /** 定位到自身位置：记录中有最新轨迹点时直接用；否则实时获取当前定位。 */
  const focusOnSelf = async () => {
    const map = mapRef.current;
    const current = pointsRef.current;
    const lastPoint = current[current.length - 1];
    initialCenteredRef.current = true;
    if (lastPoint) {
      const coord: LngLat = [lastPoint.lon, lastPoint.lat];
      lastSelfCoordRef.current = coord;
      setSelfLocated(true);
      if (map) {
        map.flyTo({
          center: coord,
          zoom: Math.max(map.getZoom(), 16),
          duration: 600,
        });
      }
      return;
    }
    const seq = locateSeqRef.current + 1;
    locateSeqRef.current = seq;
    setLocating(true);
    try {
      const coord = await fetchCurrentPosition();
      if (seq !== locateSeqRef.current) return;
      lastSelfCoordRef.current = coord;
      setSelfLocated(true);
      // 等待定位期间若已经收到轨迹点，由轨迹跟随逻辑负责居中，避免镜头再次跳动
      if (pointsRef.current.length > 0) return;
      const currentMap = mapRef.current;
      if (currentMap && pointsRef.current.length === 0) {
        if (!selfMarkerRef.current) {
          selfMarkerRef.current = new maplibregl.Marker({
            element: makeSelfNode(),
            anchor: "center",
          })
            .setLngLat(coord)
            .addTo(currentMap);
        } else {
          selfMarkerRef.current.setLngLat(coord);
          if (!currentMap.getContainer().contains(selfMarkerRef.current.getElement())) {
            selfMarkerRef.current.addTo(currentMap);
          }
        }
      }
      if (currentMap) {
        currentMap.flyTo({
          center: coord,
          zoom: Math.max(currentMap.getZoom(), 16),
          duration: 600,
        });
      }
    } catch {
      if (seq !== locateSeqRef.current) return;
      const fallback = lastSelfCoordRef.current;
      if (fallback && mapRef.current) {
        mapRef.current.flyTo({
          center: fallback,
          zoom: Math.max(mapRef.current.getZoom(), 16),
          duration: 600,
        });
      }
      showNotice(
        getPrefs().language === "en"
          ? "Unable to get your location. Check location permission and try again."
          : "无法获取当前位置，请检查定位权限或到空旷处重试",
      );
    } finally {
      if (seq === locateSeqRef.current) setLocating(false);
    }
  };

  // 点击开始记录后立即定位到自身位置，并重置首次跟随缩放
  useEffect(() => {
    if (!ready) return;
    if (centerSignal === lastCenterSignalRef.current) return;
    lastCenterSignalRef.current = centerSignal;
    zoomedRef.current = false;
    void focusOnSelf();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centerSignal, ready]);

  // 未开始记录时自动显示自身当前位置（已授权时静默获取）
  useEffect(() => {
    if (mode !== "live" || !ready) return;
    if (pointsRef.current.length > 0 || centerSignal > 0) return;
    let cancelled = false;
    const run = async () => {
      try {
        if (inTauri) {
          const permissions = await checkPermissions();
          if (permissions.location !== "granted") return;
        }
        const coord = await fetchCurrentPosition();
        if (cancelled) return;
        lastSelfCoordRef.current = coord;
        setSelfLocated(true);
        const map = mapRef.current;
        if (!map || pointsRef.current.length > 0) return;
        if (!selfMarkerRef.current) {
          selfMarkerRef.current = new maplibregl.Marker({
            element: makeSelfNode(),
            anchor: "center",
          })
            .setLngLat(coord)
            .addTo(map);
        } else {
          selfMarkerRef.current.setLngLat(coord);
          if (!map.getContainer().contains(selfMarkerRef.current.getElement())) {
            selfMarkerRef.current.addTo(map);
          }
        }
        if (!initialCenteredRef.current) {
          initialCenteredRef.current = true;
          map.jumpTo({ center: coord, zoom: Math.max(map.getZoom(), 16) });
        }
      } catch {
        // 未授权或定位失败时保持默认视图，用户可点击定位按钮重试
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, ready]);

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // 记录轨迹时断网：有离线瓦片则自动切到离线图层，没有下载则保持原方式
  useEffect(() => {
    if (!autoOffline) {
      autoOfflinePrevRef.current = null;
      return;
    }
    let cancelled = false;
    if (!online) {
      if (styleIdRef.current === "offline") return;
      void hasOfflineTiles().then((hasTiles) => {
        if (cancelled || !hasTiles || styleIdRef.current === "offline") return;
        autoOfflinePrevRef.current = styleIdRef.current;
        setMapStyle("offline");
      });
    } else if (autoOfflinePrevRef.current) {
      const previous = autoOfflinePrevRef.current;
      autoOfflinePrevRef.current = null;
      if (styleIdRef.current === "offline") setMapStyle(previous);
    }
    return () => {
      cancelled = true;
    };
  }, [autoOffline, online]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let map: maplibregl.Map | null = null;
    let observer: ResizeObserver | null = null;
    let raf = 0;

    const initialOnline = typeof navigator === "undefined" ? true : navigator.onLine;
    resolveMapStyle(styleIdRef.current, dynastyRef.current, initialOnline)
      .then((style) => {
        if (cancelled) return;
        try {
          ensureOfflineProtocol();
          map = new maplibregl.Map({
            container: host,
            style: style as never,
            center: DEFAULT_CENTER,
            zoom: 15,
            minZoom: 3,
            maxZoom: 19,
            attributionControl: false,
            fadeDuration: 180,
          });
          map.addControl(
            new maplibregl.AttributionControl({ compact: true }),
            "bottom-right",
          );
        } catch {
          setFailed(true);
          return;
        }

        mapRef.current = map;
        setActiveMap(map);
        appliedKeyRef.current = styleKey(
          styleIdRef.current,
          dynastyRef.current,
          initialOnline,
        );

        const installLayers = () => {
          if (!map) return;
          if (!map.getSource("route")) {
            map.addSource("route", { type: "geojson", data: emptyRoute() });
          }
          if (!map.getLayer("route-outline")) {
            map.addLayer({
              id: "route-outline",
              type: "line",
              source: "route",
              layout: { "line-cap": "round", "line-join": "round" },
              paint: {
                "line-color": outlineRef.current,
                "line-width": 11,
                "line-opacity": 0.95,
              },
            });
          }
          if (!map.getLayer("route-line")) {
            map.addLayer({
              id: "route-line",
              type: "line",
              source: "route",
              layout: { "line-cap": "round", "line-join": "round" },
              paint: { "line-color": strokeRef.current, "line-width": 6.5 },
            });
          }
          if (!map.getSource("route-progress")) {
            map.addSource("route-progress", { type: "geojson", data: emptyRoute() });
          }
          if (!map.getLayer("route-progress-outline")) {
            map.addLayer({
              id: "route-progress-outline",
              type: "line",
              source: "route-progress",
              layout: { "line-cap": "round", "line-join": "round" },
              paint: {
                "line-color": outlineRef.current,
                "line-width": 11,
                "line-opacity": 0.95,
              },
            });
          }
          if (!map.getLayer("route-progress-line")) {
            map.addLayer({
              id: "route-progress-line",
              type: "line",
              source: "route-progress",
              layout: { "line-cap": "round", "line-join": "round" },
              paint: { "line-color": strokeRef.current, "line-width": 6.5 },
            });
          }
          if (map.getLayer("route-line")) {
            map.setPaintProperty("route-line", "line-color", strokeRef.current);
          }
          if (map.getLayer("route-outline")) {
            map.setPaintProperty("route-outline", "line-color", outlineRef.current);
          }
          if (map.getLayer("route-progress-line")) {
            map.setPaintProperty("route-progress-line", "line-color", strokeRef.current);
          }
          if (map.getLayer("route-progress-outline")) {
            map.setPaintProperty(
              "route-progress-outline",
              "line-color",
              outlineRef.current,
            );
          }
          // 样式重建后 source 被重置，需要强制重新写入路线数据
          lastRouteInputsRef.current = null;
          replayModeRef.current = null;
          applyRef.current();
          setReady(true);

          const fitTarget = pendingFitRef.current;
          if (fitTarget && styleIdRef.current === "history") {
            pendingFitRef.current = null;
            map.fitBounds(dynastyBounds(fitTarget), {
              padding: 36,
              duration: 700,
            });
          }
        };

        map.on("style.load", installLayers);
        map.on("load", installLayers);
        // 内联样式可能在构造时即完成加载，主动补一次。
        if (map.isStyleLoaded()) installLayers();
        map.on("error", () => {
          // 样式切换过程中的单瓦片错误不切换到示意地图
        });

        const resize = () => map?.resize();
        observer = new ResizeObserver(resize);
        observer.observe(host);
        raf = requestAnimationFrame(resize);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      observer?.disconnect();
      startMarkerRef.current?.remove();
      endMarkerRef.current?.remove();
      meMarkerRef.current?.remove();
      selfMarkerRef.current?.remove();
      replayMarkerRef.current?.remove();
      for (const marker of annotationMarkersRef.current.values()) marker.remove();
      annotationMarkersRef.current.clear();
      startMarkerRef.current = null;
      endMarkerRef.current = null;
      meMarkerRef.current = null;
      selfMarkerRef.current = null;
      replayMarkerRef.current = null;
      setActiveMap(null);
      map?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const nextKey = styleKey(styleId, dynasty, online);
    if (nextKey === appliedKeyRef.current) return;
    const map = mapRef.current;
    if (!map) return;
    let cancelled = false;
    let timeout = 0;
    setSwitching(true);
    resolveMapStyle(styleId, dynasty, online)
      .then((style) => {
        if (cancelled || !mapRef.current) return;
        if (styleKey(styleId, dynasty, online) !== nextKey) return;
        appliedKeyRef.current = nextKey;
        const currentMap = mapRef.current;
        const finish = () => {
          window.clearTimeout(timeout);
          setSwitching(false);
        };
        currentMap.once("style.load", finish);
        timeout = window.setTimeout(finish, 6000);
        // 强制整体替换，避免栅格与矢量样式之间残留旧图层
        currentMap.setStyle(style as never, { diff: false } as never);
        if (currentMap.isStyleLoaded()) finish();
      })
      .catch(() => {
        if (!cancelled) setSwitching(false);
      });
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [styleId, dynasty, ready, online]);

  useEffect(() => {
    if (!ready) return;
    const map = mapRef.current;
    if (!map) return;

    const apply = () => {
      if (!mapRef.current || !map.getSource("route")) return;
      const current = pointsRef.current;
      const currentProgress = progressRef.current;
      const geometry = routeGeometryRef.current;
      const hasGeometry = Boolean(geometry && geometry.length >= 2);
      const coordinates: LngLat[] = hasGeometry
        ? (geometry as LngLat[])
        : current.map((point) => [point.lon, point.lat] as LngLat);
      const data = lineData(coordinates);
      const lastInputs = lastRouteInputsRef.current;
      const routeChanged =
        !lastInputs ||
        lastInputs.points !== current ||
        lastInputs.geometry !== geometry;
      if (routeChanged) {
        const source = map.getSource("route") as maplibregl.GeoJSONSource | undefined;
        source?.setData(data as never);
        lastRouteInputsRef.current = { points: current, geometry };
        if (map.getLayer("route-line")) {
          map.setPaintProperty("route-line", "line-color", strokeRef.current);
        }
        if (map.getLayer("route-outline")) {
          map.setPaintProperty("route-outline", "line-color", outlineRef.current);
        }
      }

      // 回放：整条路线淡显，走过的部分用高亮折线逐段绘制
      const isReplay = currentProgress !== null && currentProgress !== undefined;
      const progressCoords =
        isReplay && coordinates.length > 1
          ? sliceCoordinates(coordinates, currentProgress as number)
          : [];
      const progressSource = map.getSource("route-progress") as
        | maplibregl.GeoJSONSource
        | undefined;
      progressSource?.setData(lineData(progressCoords) as never);
      if (replayModeRef.current !== isReplay) {
        replayModeRef.current = isReplay;
        if (map.getLayer("route-line")) {
          map.setPaintProperty("route-line", "line-opacity", isReplay ? 0.25 : 1);
        }
        if (map.getLayer("route-outline")) {
          map.setPaintProperty("route-outline", "line-opacity", isReplay ? 0.32 : 0.95);
        }
      }

      const first = current[0];
      const last = current[current.length - 1];
      const fallbackFirst: LngLat | null = first ? [first.lon, first.lat] : null;
      const fallbackLast: LngLat | null = last ? [last.lon, last.lat] : null;
      const firstCoord: LngLat | null = hasGeometry
        ? coordinates[0]
        : fallbackFirst;
      const lastCoord: LngLat | null = hasGeometry
        ? coordinates[coordinates.length - 1]
        : fallbackLast;
      // 实时记录时自身标记与镜头始终跟随最新 GPS 点，避免匹配结果滞后导致位置回跳
      const liveCoord = fallbackLast ?? lastCoord;

      if (firstCoord) {
        if (!startMarkerRef.current) {
          startMarkerRef.current = new maplibregl.Marker({
            element: makeNode("start"),
            anchor: "center",
          })
            .setLngLat(firstCoord)
            .addTo(map);
        } else {
          startMarkerRef.current.setLngLat(firstCoord);
          if (!map.getContainer().contains(startMarkerRef.current.getElement())) {
            startMarkerRef.current.addTo(map);
          }
        }
      } else {
        startMarkerRef.current?.remove();
        startMarkerRef.current = null;
      }

      if (last && lastCoord) {
        const previous = current.length > 1 ? current[current.length - 2] : null;
        const heading =
          typeof last.heading === "number" && Number.isFinite(last.heading)
            ? last.heading
            : previous
              ? bearingBetween(previous, last)
              : 0;

        if (mode === "live" && liveCoord) {
          if (!meMarkerRef.current) {
            meMarkerRef.current = new maplibregl.Marker({
              element: makeMeNode(activityRef.current),
              anchor: "center",
            })
              .setLngLat(liveCoord)
              .addTo(map);
          } else {
            meMarkerRef.current.setLngLat(liveCoord);
            if (!map.getContainer().contains(meMarkerRef.current.getElement())) {
              meMarkerRef.current.addTo(map);
            }
          }
          updateMeMarker(meMarkerRef.current, activityRef.current, heading);
          endMarkerRef.current?.remove();
          endMarkerRef.current = null;
          selfMarkerRef.current?.remove();
          selfMarkerRef.current = null;
          lastSelfCoordRef.current = liveCoord;
          initialCenteredRef.current = true;
        } else {
          if (!endMarkerRef.current) {
            endMarkerRef.current = new maplibregl.Marker({
              element: makeNode("end"),
              anchor: "center",
            })
              .setLngLat(lastCoord)
              .addTo(map);
          } else {
            endMarkerRef.current.setLngLat(lastCoord);
            if (!map.getContainer().contains(endMarkerRef.current.getElement())) {
              endMarkerRef.current.addTo(map);
            }
          }
          meMarkerRef.current?.remove();
          meMarkerRef.current = null;
          selfMarkerRef.current?.remove();
          selfMarkerRef.current = null;
        }

        if (mode === "live" && liveCoord) {
          if (!zoomedRef.current) {
            map.jumpTo({ center: liveCoord, zoom: 16 });
            zoomedRef.current = true;
          } else {
            map.easeTo({ center: liveCoord, duration: 400 });
          }
        }
      } else {
        endMarkerRef.current?.remove();
        endMarkerRef.current = null;
        meMarkerRef.current?.remove();
        meMarkerRef.current = null;
        if (mode === "live" && lastSelfCoordRef.current) {
          if (!selfMarkerRef.current) {
            selfMarkerRef.current = new maplibregl.Marker({
              element: makeSelfNode(),
              anchor: "center",
            })
              .setLngLat(lastSelfCoordRef.current)
              .addTo(map);
          } else {
            selfMarkerRef.current.setLngLat(lastSelfCoordRef.current);
            if (!map.getContainer().contains(selfMarkerRef.current.getElement())) {
              selfMarkerRef.current.addTo(map);
            }
          }
        } else {
          selfMarkerRef.current?.remove();
          selfMarkerRef.current = null;
        }
      }

      if (mode === "detail" && !fittedRef.current && coordinates.length > 1) {
        const bounds = new maplibregl.LngLatBounds();
        for (const coordinate of coordinates) bounds.extend(coordinate);
        map.fitBounds(bounds, { padding: 42, maxZoom: 17, duration: 0 });
        fittedRef.current = true;
      }

      if (isReplay && progressCoords.length > 0) {
        const replayCoord = progressCoords[progressCoords.length - 1];
        if (!replayMarkerRef.current) {
          replayMarkerRef.current = new maplibregl.Marker({
            element: makeNode("replay"),
            anchor: "center",
          })
            .setLngLat(replayCoord)
            .addTo(map);
        } else {
          replayMarkerRef.current.setLngLat(replayCoord);
          if (!map.getContainer().contains(replayMarkerRef.current.getElement())) {
            replayMarkerRef.current.addTo(map);
          }
        }
      } else {
        replayMarkerRef.current?.remove();
        replayMarkerRef.current = null;
      }
    };

    applyRef.current = apply;
    apply();
  }, [points, progress, ready, mode, styleId, routeGeometry]);

  useEffect(() => {
    if (ready) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawRouteOnCanvas(canvas, points, {
      background: "#E9E3D6",
      grid: true,
      stroke,
      strokeWidth: 4.5,
      nodes: points.length > 1,
      progress,
      padding: 26,
      emptyText,
    });
  }, [points, progress, ready, stroke, emptyText]);

  useEffect(() => {
    if (ready) return;
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) return;
    const redraw = () =>
      drawRouteOnCanvas(canvas, pointsRef.current, {
        background: "#E9E3D6",
        grid: true,
        stroke: strokeRef.current,
        strokeWidth: 4.5,
        nodes: pointsRef.current.length > 1,
        progress: progressRef.current,
        padding: 26,
        emptyText,
      });
    const observer = new ResizeObserver(redraw);
    observer.observe(host);
    redraw();
    return () => observer.disconnect();
  }, [ready, emptyText]);

  useEffect(() => {
    if (!ready) return;
    const map = mapRef.current;
    if (!map) return;
    const markers = annotationMarkersRef.current;
    for (const marker of markers.values()) marker.remove();
    markers.clear();
    for (const annotation of annotations) {
      const marker = new maplibregl.Marker({
        element: makeAnnotationNode(annotation.photo),
        anchor: "bottom",
      })
        .setLngLat([annotation.lon, annotation.lat])
        .addTo(map);
      markers.set(annotation.id, marker);
    }
    return () => {
      for (const marker of markers.values()) marker.remove();
      markers.clear();
    };
  }, [annotations, ready]);

  const handleHistoryPick = (next: HistoryDynasty) => {
    const map = mapRef.current;
    if (!map) return;
    const center = map.getCenter();
    if (!pointInDynasty(next, center.lng, center.lat)) {
      setMapStyle("street");
      showNotice(
        `${dynastyLabel(next)}朝疆域暂未覆盖此处，暂无素材，已切回默认街景。`,
      );
      return;
    }
    const alreadyApplied =
      styleIdRef.current === "history" && appliedKeyRef.current.startsWith("history:");
    if (alreadyApplied) {
      map.fitBounds(dynastyBounds(next), { padding: 36, duration: 700 });
    } else {
      pendingFitRef.current = next;
    }
    setHistoryDynasty(next);
    setMapStyle("history");
  };

  return (
    <div className={`map-view ${className}`}>
      <canvas ref={canvasRef} className="map-canvas" />
      <div
        ref={hostRef}
        className="map-maplibre"
        style={failed ? { display: "none" } : undefined}
      />
      {showBadge && mode !== "detail" && (
        <div className="map-badge">
          <span className={`map-badge-dot ${ready ? "online" : ""}`} />
          {ready
            ? styleId === "history"
              ? `历史 · ${dynastyLabel(dynasty)}`
              : styleLabel(styleId)
            : failed
              ? "示意地图"
              : "地图加载中"}
        </div>
      )}
      {switching && (
        <div className="map-style-loading">
          <span>正在切换图层…</span>
        </div>
      )}
      {notice && (
        <div className="map-notice" role="status">
          {notice}
        </div>
      )}
      {!failed && mode !== "detail" && (
        <MapStylePicker onPickHistory={handleHistoryPick} />
      )}
      {!failed && mode === "live" && (
        <button
          type="button"
          className={`map-locate-btn ${locating ? "locating" : ""} ${selfLocated ? "active" : ""}`}
          onClick={() => void focusOnSelf()}
          disabled={locating}
          aria-label={
            getPrefs().language === "en" ? "Show my location" : "显示我的位置"
          }
          title={getPrefs().language === "en" ? "Show my location" : "显示我的位置"}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="3.2" fill="currentColor" />
            <circle
              cx="12"
              cy="12"
              r="6.6"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            />
            <path
              d="M12 2.4v3.1M12 18.5v3.1M2.4 12h3.1M18.5 12h3.1"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>
      )}
    </div>
  );
}
