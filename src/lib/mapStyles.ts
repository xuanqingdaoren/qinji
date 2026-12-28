import { useSyncExternalStore } from "react";
import type { StyleSpecification } from "maplibre-gl";
import { getOfflineZoomRange } from "./offline";
import { getPrefs } from "./prefs";

const LIBERTY_URL = "https://tiles.openfreemap.org/styles/liberty";
const DARK_URL = "https://tiles.openfreemap.org/styles/dark";
const STORAGE_KEY = "qinji.mapStyle";

export const MAP_STYLE_OPTIONS = [
  { id: "street", label: "街景", desc: "明亮完整的街道地图", swatch: "street" },
  { id: "night", label: "夜间", desc: "暗色底图，适合夜路", swatch: "night" },
  { id: "terrain", label: "地形", desc: "真实卫星影像与山体阴影", swatch: "terrain" },
  { id: "game", label: "游戏", desc: "高对比的游戏世界配色", swatch: "game" },
  { id: "history", label: "历史", desc: "疆域、山川与历史行政区划", swatch: "history" },
  { id: "offline", label: "离线", desc: "断网时自动启用，设置中可按行政区下载", swatch: "offline" },
] as const;

export type MapStyleId = (typeof MAP_STYLE_OPTIONS)[number]["id"];

interface Palette {
  name: string;
  bg: string;
  land: string;
  landLine: string;
  residential: string;
  park: string;
  parkLine: string;
  wood: string;
  grass: string;
  sand: string;
  ice: string;
  water: string;
  waterLine: string;
  building: string;
  facility: string;
  aeroway: string;
  motorway: string;
  trunk: string;
  primary: string;
  secondary: string;
  minor: string;
  roadCasing: string;
  rail: string;
  boundary: string;
  border: string;
  text: string;
  halo: string;
  icon: string;
  haloWidth: number;
}

const GAME_PALETTE: Palette = {
  name: "game",
  bg: "#122019",
  land: "#1b2e22",
  landLine: "#0d1711",
  residential: "#20362a",
  park: "#1e4527",
  parkLine: "#2e6b3f",
  wood: "#173b22",
  grass: "#24502c",
  sand: "#5b4a2a",
  ice: "#2a4a4a",
  water: "#163b4a",
  waterLine: "#1f5a6e",
  building: "#263a2b",
  facility: "#28452f",
  aeroway: "#2e3b3a",
  motorway: "#f2c14e",
  trunk: "#e8a94a",
  primary: "#d98e3b",
  secondary: "#8fa05a",
  minor: "#5b6b4a",
  roadCasing: "#0a130d",
  rail: "#7a6a4a",
  boundary: "#4b7a5a",
  border: "#2a3b2d",
  text: "#eaf3dc",
  halo: "#0b140e",
  icon: "#d7e8c2",
  haloWidth: 2,
};

const HISTORY_PALETTE: Palette = {
  name: "history",
  bg: "#e8dcc0",
  land: "#f1e7cf",
  landLine: "#d8c8a6",
  residential: "#efe2c8",
  park: "#cfd9b4",
  parkLine: "#a8b78c",
  wood: "#c3cf9f",
  grass: "#d8dfb5",
  sand: "#e6d3a8",
  ice: "#dfe8e0",
  water: "#b9cdc7",
  waterLine: "#8fada4",
  building: "#e6d6b8",
  facility: "#ead9ba",
  aeroway: "#e3d4b4",
  motorway: "#b08a5a",
  trunk: "#b39263",
  primary: "#9c7c50",
  secondary: "#a98d63",
  minor: "#bfa982",
  roadCasing: "#d6c3a0",
  rail: "#9a8464",
  boundary: "#a98a5f",
  border: "#cbb78f",
  text: "#4a3b2a",
  halo: "#f6eeda",
  icon: "#6d5a40",
  haloWidth: 2,
};

const TERRAIN_STYLE: StyleSpecification = {
  version: 8,
  name: "秦迹 · 真实地形",
  sources: {
    imagery: {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: "Esri · Maxar · Earthstar Geographics",
    },
    hillshade: {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 16,
      attribution: "Esri World Hillshade",
    },
  },
  layers: [
    { id: "background", type: "background", paint: { "background-color": "#0d1518" } },
    {
      id: "imagery",
      type: "raster",
      source: "imagery",
      paint: {
        "raster-opacity": 1,
        "raster-saturation": 0.18,
        "raster-contrast": 0.06,
      },
    },
    {
      id: "hillshade",
      type: "raster",
      source: "hillshade",
      paint: {
        "raster-opacity": 0.32,
        "raster-brightness-min": 0.05,
        "raster-brightness-max": 0.95,
      },
    },
  ],
};

/**
 * 离线底图：
 * - 断网时使用 qinji-offline:// 协议读取已下载的离线瓦片；
 * - 在线时直接请求 OSM 街道瓦片，保证未下载区域也能正常显示。
 */
export function offlineStyle(online = true): StyleSpecification {
  const { minZoom, maxZoom } = getOfflineZoomRange();
  return {
    version: 8,
    name: "秦迹 · 离线地图",
    sources: {
      street: online
        ? {
            type: "raster",
            tiles: ["https://tile.openstreetmap.de/{z}/{x}/{y}.png"],
            tileSize: 256,
            maxzoom: 19,
            attribution: "© OpenStreetMap contributors",
          }
        : {
            type: "raster",
            tiles: ["qinji-offline://tile/{z}/{y}/{x}"],
            tileSize: 256,
            minzoom: minZoom,
            maxzoom: maxZoom,
            attribution: "© OpenStreetMap contributors",
          },
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#e9e5dc" } },
      {
        id: "offline-street",
        type: "raster",
        source: "street",
        paint: { "raster-opacity": 1 },
      },
    ],
  };
}

export type HistoryDynasty = "qin" | "han" | "tang" | "ming";

export const HISTORY_DYNASTIES: Array<{
  id: HistoryDynasty;
  label: string;
  years: string;
}> = [
  { id: "qin", label: "秦", years: "前221—前206" },
  { id: "han", label: "汉", years: "前202—220" },
  { id: "tang", label: "唐", years: "618—907" },
  { id: "ming", label: "明", years: "1368—1644" },
];

interface Territory {
  name: string;
  color: string;
  border: string;
  ring: Array<[number, number]>;
}

/**
 * 各朝代疆域为示意范围，按历史最大控制区概化，
 * 用于氛围呈现，并非精确历史边界。
 */
const HISTORY_TERRITORY: Record<HistoryDynasty, Territory> = {
  qin: {
    name: "秦",
    color: "#4a4640",
    border: "#8c2f24",
    ring: [
      [103.5, 36.5],
      [104.5, 38.5],
      [106.5, 40.2],
      [109, 41.5],
      [112, 41.8],
      [116, 42.5],
      [119.5, 42.3],
      [122, 41.2],
      [124.5, 40.2],
      [123, 39.3],
      [121.5, 38.8],
      [121, 37.5],
      [122, 37],
      [121.5, 35.5],
      [120.5, 34],
      [121.5, 32],
      [121.8, 30.5],
      [120.5, 28.5],
      [118.5, 26.5],
      [117, 24.5],
      [114, 22.8],
      [112, 21.8],
      [110, 21.5],
      [108.2, 21.3],
      [106.7, 22.5],
      [105.5, 23.5],
      [104, 25.5],
      [103, 27.5],
      [103.5, 29.5],
      [102.8, 31.5],
      [103.5, 33.5],
      [104.5, 35],
    ],
  },
  han: {
    name: "汉",
    color: "#8c2f24",
    border: "#5b1c14",
    ring: [
      [73.5, 39.5],
      [76, 41.5],
      [80, 43.5],
      [85, 45.5],
      [90, 46.5],
      [95, 47],
      [100, 47.5],
      [105, 47.5],
      [110, 47.5],
      [115, 48.5],
      [120, 49.5],
      [124, 48.5],
      [127, 46.5],
      [128.5, 44],
      [128, 42.5],
      [126, 41],
      [124.5, 40],
      [122, 39.5],
      [121, 38],
      [122, 36.5],
      [121, 34],
      [121, 32],
      [122, 30.5],
      [120.5, 28],
      [119, 26],
      [116.5, 23.5],
      [113, 22],
      [110, 20.8],
      [108, 18.5],
      [106, 19.5],
      [104.5, 21.5],
      [102, 23],
      [100, 24.5],
      [99, 26],
      [98, 28],
      [97, 30],
      [95, 32],
      [92, 34],
      [89, 35],
      [86, 36],
      [82, 36.5],
      [79, 37.5],
      [76, 37.5],
    ],
  },
  tang: {
    name: "唐",
    color: "#c08a2e",
    border: "#7a4f14",
    ring: [
      [70, 39.5],
      [72, 42],
      [76, 45],
      [80, 47],
      [85, 49],
      [90, 50.5],
      [95, 51.5],
      [100, 51.5],
      [105, 51.5],
      [110, 51],
      [115, 50.5],
      [120, 50],
      [124, 49],
      [127, 47.5],
      [130, 45.5],
      [130, 43],
      [128, 41],
      [126, 40],
      [124, 39],
      [122, 38],
      [121, 36],
      [122, 34],
      [121, 32],
      [122, 30],
      [120, 27.5],
      [118, 25.5],
      [116, 23],
      [113, 21.5],
      [110, 20],
      [108, 18],
      [106, 19],
      [104, 21],
      [102, 23],
      [100, 25],
      [99, 27],
      [98, 29],
      [96, 31],
      [94, 33],
      [92, 34.5],
      [89, 35.5],
      [86, 36.5],
      [83, 37],
      [80, 37.5],
      [77, 38],
      [74, 38.5],
    ],
  },
  ming: {
    name: "明",
    color: "#35566b",
    border: "#1e3440",
    ring: [
      [97.5, 39.5],
      [99, 41],
      [102, 42.5],
      [106, 43.5],
      [110, 44.5],
      [114, 45],
      [118, 45.5],
      [122, 45],
      [125, 44],
      [127, 42.5],
      [126, 41],
      [124, 40],
      [122, 40],
      [121, 38.5],
      [122, 37],
      [121, 35],
      [121, 33],
      [122, 31],
      [121, 29],
      [120, 27],
      [118, 24.5],
      [115, 22.5],
      [112, 21.5],
      [110, 20.5],
      [109, 20],
      [108, 21.5],
      [106, 22.5],
      [104, 23.5],
      [102, 24.5],
      [100, 26],
      [99, 28],
      [98, 30],
      [97.5, 32],
      [97, 34],
      [97.5, 36.5],
    ],
  },
};

const DYNASTY_LABEL_EN: Record<HistoryDynasty, string> = {
  qin: "Qin",
  han: "Han",
  tang: "Tang",
  ming: "Ming",
};

export function dynastyLabel(dynasty: HistoryDynasty): string {
  if (getPrefs().language === "en") return DYNASTY_LABEL_EN[dynasty] ?? "Qin";
  return HISTORY_DYNASTIES.find((item) => item.id === dynasty)?.label ?? "秦";
}

export function dynastyYears(dynasty: HistoryDynasty): string {
  return HISTORY_DYNASTIES.find((item) => item.id === dynasty)?.years ?? "";
}

export function dynastyBounds(
  dynasty: HistoryDynasty,
): [[number, number], [number, number]] {
  const ring = HISTORY_TERRITORY[dynasty].ring;
  let minLng = ring[0][0];
  let maxLng = ring[0][0];
  let minLat = ring[0][1];
  let maxLat = ring[0][1];
  for (const [lng, lat] of ring) {
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}

/** 射线法判断坐标是否落在该朝代疆域内。 */
export function pointInDynasty(
  dynasty: HistoryDynasty,
  lng: number,
  lat: number,
): boolean {
  const ring = HISTORY_TERRITORY[dynasty].ring;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const crosses =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

interface DivisionPlace {
  name: string;
  at: [number, number];
}

interface DivisionSet {
  places: DivisionPlace[];
  borders: Array<Array<[number, number]>>;
}

/** 各朝代内部行政区划示意：名称按当时叫法，边界为概化线。 */
const HISTORY_DIVISIONS: Record<HistoryDynasty, DivisionSet> = {
  qin: {
    places: [
      { name: "内史", at: [108.8, 34.3] },
      { name: "陇西", at: [104.5, 35.8] },
      { name: "上郡", at: [109, 38] },
      { name: "河东", at: [111.5, 35.6] },
      { name: "太原", at: [112.5, 37.6] },
      { name: "邯郸", at: [114.6, 36.6] },
      { name: "巨鹿", at: [115.5, 38] },
      { name: "琅琊", at: [118.8, 35.6] },
      { name: "泗水", at: [117.6, 34.2] },
      { name: "九江", at: [116.8, 30.6] },
      { name: "会稽", at: [120.3, 29.8] },
      { name: "南郡", at: [112.2, 30.6] },
      { name: "蜀郡", at: [104, 30.5] },
      { name: "汉中", at: [107, 33.1] },
      { name: "长沙", at: [112.5, 28] },
      { name: "南海", at: [113.5, 23.3] },
      { name: "桂林", at: [109.5, 24.2] },
      { name: "象郡", at: [107.5, 21.9] },
    ],
    borders: [
      [
        [104.5, 36.8],
        [109, 37.4],
        [113.5, 37.8],
        [118, 37.2],
      ],
      [
        [103.8, 34.2],
        [108.5, 34.8],
        [112.5, 34.2],
        [117, 34],
        [121, 33.5],
      ],
      [
        [104, 31],
        [109, 31.3],
        [114, 30.8],
        [119, 30.2],
      ],
      [
        [105.5, 27],
        [110, 26.6],
        [114, 26.2],
      ],
      [
        [108.4, 40.2],
        [108.6, 36.5],
        [109, 31.5],
        [110, 27.5],
        [110.6, 22.5],
      ],
      [
        [113, 40.8],
        [113.2, 36.5],
        [113.6, 31.5],
        [114, 26.5],
        [113.5, 22.6],
      ],
      [
        [117.5, 41.4],
        [118, 37.5],
        [118.4, 33],
        [119, 28.5],
        [118, 24.2],
      ],
    ],
  },
  han: {
    places: [
      { name: "司隶", at: [108.8, 34.8] },
      { name: "豫州", at: [114, 33.5] },
      { name: "兖州", at: [116.5, 35.3] },
      { name: "徐州", at: [118, 34.2] },
      { name: "青州", at: [119, 36.8] },
      { name: "冀州", at: [115.5, 37.8] },
      { name: "幽州", at: [117.5, 40] },
      { name: "并州", at: [112.5, 38.5] },
      { name: "凉州", at: [102.5, 37.5] },
      { name: "益州", at: [104, 30] },
      { name: "荆州", at: [112, 29.5] },
      { name: "扬州", at: [118, 30.5] },
      { name: "交州", at: [108.5, 22.5] },
      { name: "朔方", at: [108, 40.5] },
    ],
    borders: [
      [
        [98, 40],
        [104, 40.5],
        [110, 41],
        [116, 41.5],
        [122, 41],
      ],
      [
        [98, 36.5],
        [104, 36.8],
        [110, 36.5],
        [116, 36],
        [121, 35.5],
      ],
      [
        [98, 32.5],
        [104, 32.5],
        [110, 32],
        [116, 31.5],
        [121, 30.5],
      ],
      [
        [100, 27.5],
        [106, 27],
        [112, 26.5],
        [118, 26],
      ],
      [
        [80, 42],
        [85, 42.2],
        [90, 42],
        [95, 41.5],
      ],
      [
        [104, 45],
        [104, 40],
        [104.5, 36],
        [105, 32],
        [104, 28],
        [104, 23],
      ],
      [
        [110, 46],
        [110, 41],
        [110.5, 36],
        [110.5, 31],
        [111, 26],
        [110, 22],
      ],
      [
        [116, 46],
        [116, 41.5],
        [116.5, 36],
        [116.5, 31],
        [116, 26],
      ],
      [
        [121, 44],
        [121, 39],
        [121.5, 34],
        [121, 30],
        [120, 26],
      ],
    ],
  },
  tang: {
    places: [
      { name: "关内道", at: [107.8, 37.5] },
      { name: "河南道", at: [114, 34] },
      { name: "河东道", at: [112, 37.5] },
      { name: "河北道", at: [116, 38.5] },
      { name: "山南道", at: [109, 32] },
      { name: "陇右道", at: [101.5, 36] },
      { name: "淮南道", at: [117, 32] },
      { name: "江南道", at: [118, 29.5] },
      { name: "剑南道", at: [104, 30] },
      { name: "岭南道", at: [111, 23] },
    ],
    borders: [
      [
        [75, 41],
        [82, 42],
        [89, 43],
        [96, 43],
        [103, 44],
        [110, 44.5],
        [117, 45],
        [124, 44.5],
      ],
      [
        [75, 38],
        [82, 38.5],
        [89, 39],
        [96, 39],
        [103, 39.5],
        [110, 39.5],
        [117, 40],
        [124, 39.5],
      ],
      [
        [80, 35.5],
        [88, 36],
        [96, 36],
        [104, 36],
        [112, 35.5],
        [120, 35],
      ],
      [
        [85, 32],
        [93, 32],
        [101, 32],
        [109, 31.5],
        [117, 31],
        [122, 30],
      ],
      [
        [78, 38.5],
        [78, 35],
        [80, 31],
      ],
      [
        [95, 50],
        [95, 44],
        [96, 39],
        [97, 34],
        [98, 29],
        [100, 25],
      ],
      [
        [105, 50],
        [105, 44],
        [105, 39],
        [106, 34],
        [106, 29],
        [105, 24],
      ],
      [
        [115, 49],
        [115, 44],
        [115, 39],
        [116, 34],
        [116, 29],
        [115, 24],
      ],
      [
        [122, 48],
        [122, 43],
        [122, 38],
        [122, 33],
        [121, 29],
      ],
    ],
  },
  ming: {
    places: [
      { name: "北直隶", at: [115.8, 39.2] },
      { name: "南直隶", at: [118.5, 32] },
      { name: "山东", at: [118, 36.5] },
      { name: "山西", at: [112.5, 37.5] },
      { name: "河南", at: [113.5, 34] },
      { name: "陕西", at: [107, 35] },
      { name: "四川", at: [104, 30.5] },
      { name: "湖广", at: [112, 29] },
      { name: "江西", at: [115.5, 27.5] },
      { name: "浙江", at: [120, 29.5] },
      { name: "福建", at: [118.5, 26] },
      { name: "广东", at: [113.5, 23.5] },
      { name: "广西", at: [109, 23.5] },
      { name: "云南", at: [102, 25] },
      { name: "贵州", at: [106.5, 26.5] },
    ],
    borders: [
      [
        [99, 41],
        [106, 42],
        [113, 42.5],
        [120, 42],
        [125, 41],
      ],
      [
        [100, 38],
        [107, 38.5],
        [114, 38],
        [120, 37.5],
        [124, 38],
      ],
      [
        [100, 35],
        [107, 35.5],
        [114, 35],
        [120, 34.5],
      ],
      [
        [101, 31.5],
        [108, 32],
        [115, 31.5],
        [121, 31],
      ],
      [
        [102, 27.5],
        [109, 27.5],
        [116, 27],
        [119, 25.5],
      ],
      [
        [103, 24],
        [109, 24],
        [115, 23.5],
        [118, 22.5],
      ],
      [
        [104, 43],
        [104, 38],
        [105, 33],
        [105, 28],
        [104, 24],
      ],
      [
        [111, 43],
        [111, 38],
        [111.5, 33],
        [112, 28],
        [112, 23],
      ],
      [
        [118, 44],
        [118, 39],
        [118.5, 34],
        [119, 29],
        [118, 25],
      ],
    ],
  },
};

const MOUNTAIN_LABELS: Array<{ name: string; at: [number, number] }> = [
  { name: "秦岭", at: [108, 33.7] },
  { name: "太行山", at: [113.6, 36.8] },
  { name: "燕山", at: [118.8, 41.3] },
  { name: "阴山", at: [110.5, 41.2] },
  { name: "贺兰山", at: [105.9, 38.5] },
  { name: "大巴山", at: [107.5, 32] },
  { name: "南岭", at: [112.5, 25.2] },
  { name: "天山", at: [84, 42.5] },
  { name: "昆仑山", at: [85, 36] },
  { name: "祁连山", at: [99, 38.5] },
];

const RIVER_LABELS: Array<{
  names: Record<HistoryDynasty, string>;
  at: [number, number];
}> = [
  {
    names: { qin: "河水", han: "河水", tang: "黄河", ming: "黄河" },
    at: [109.5, 35.5],
  },
  {
    names: { qin: "江水", han: "江水", tang: "长江", ming: "大江" },
    at: [112, 30.4],
  },
  {
    names: { qin: "淮水", han: "淮水", tang: "淮水", ming: "淮河" },
    at: [117, 32.8],
  },
  {
    names: { qin: "渭水", han: "渭水", tang: "渭水", ming: "渭水" },
    at: [107.8, 34.4],
  },
  {
    names: { qin: "汉水", han: "汉水", tang: "汉水", ming: "汉水" },
    at: [110.5, 32.5],
  },
  {
    names: { qin: "汾水", han: "汾水", tang: "汾水", ming: "汾水" },
    at: [112, 37],
  },
  {
    names: { qin: "辽水", han: "辽水", tang: "辽水", ming: "辽河" },
    at: [122.4, 41],
  },
  {
    names: { qin: "郁水", han: "郁水", tang: "珠江", ming: "珠江" },
    at: [113, 23.4],
  },
  {
    names: { qin: "洞庭", han: "洞庭", tang: "洞庭", ming: "洞庭湖" },
    at: [112.8, 29.3],
  },
  {
    names: { qin: "彭蠡", han: "彭蠡", tang: "彭蠡", ming: "鄱阳湖" },
    at: [116.3, 29.1],
  },
];

const listeners = new Set<() => void>();

function readStyle(): MapStyleId {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (MAP_STYLE_OPTIONS.some((option) => option.id === value)) {
      return value as MapStyleId;
    }
  } catch {
    // 本地存储不可用时使用默认样式
  }
  return "street";
}

let currentStyle: MapStyleId = readStyle();

export function setMapStyle(id: MapStyleId): void {
  if (id === currentStyle) return;
  currentStyle = id;
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // 忽略存储失败
  }
  for (const listener of listeners) listener();
}

export function useMapStyle(): MapStyleId {
  return useSyncExternalStore(
    (callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    () => currentStyle,
    () => "street" as MapStyleId,
  );
}

const DYNASTY_KEY = "qinji.historyDynasty";

function readDynasty(): HistoryDynasty {
  try {
    const value = localStorage.getItem(DYNASTY_KEY);
    if (HISTORY_DYNASTIES.some((item) => item.id === value)) {
      return value as HistoryDynasty;
    }
  } catch {
    // 本地存储不可用时使用默认朝代
  }
  return "qin";
}

let currentDynasty: HistoryDynasty = readDynasty();

export function setHistoryDynasty(dynasty: HistoryDynasty): void {
  if (dynasty === currentDynasty) return;
  currentDynasty = dynasty;
  try {
    localStorage.setItem(DYNASTY_KEY, dynasty);
  } catch {
    // 忽略存储失败
  }
  for (const listener of listeners) listener();
}

export function useHistoryDynasty(): HistoryDynasty {
  return useSyncExternalStore(
    (callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    () => currentDynasty,
    () => "qin" as HistoryDynasty,
  );
}

const STYLE_LABEL_EN: Record<MapStyleId, string> = {
  street: "Street",
  night: "Night",
  terrain: "Terrain",
  game: "Game",
  history: "History",
  offline: "Offline",
};

export function styleLabel(id: MapStyleId): string {
  if (getPrefs().language === "en") return STYLE_LABEL_EN[id] ?? "Street";
  return MAP_STYLE_OPTIONS.find((option) => option.id === id)?.label ?? "街景";
}

export function isDarkStyle(id: MapStyleId): boolean {
  return id === "night" || id === "game" || id === "terrain";
}

export function outlineColorFor(id: MapStyleId): string {
  return isDarkStyle(id) ? "#0B130E" : "#F4F0E6";
}

let baseStylePromise: Promise<Record<string, unknown>> | null = null;

function loadBaseStyle(): Promise<Record<string, unknown>> {
  if (!baseStylePromise) {
    baseStylePromise = fetch(LIBERTY_URL)
      .then((response) => {
        if (!response.ok) throw new Error("地图样式加载失败");
        return response.json() as Promise<Record<string, unknown>>;
      })
      .catch((error) => {
        baseStylePromise = null;
        throw error;
      });
  }
  return baseStylePromise;
}

function fillColor(layer: Record<string, any>, palette: Palette): string {
  const sourceLayer = String(layer["source-layer"] ?? "");
  const id = String(layer.id ?? "");
  if (sourceLayer === "water") return palette.water;
  if (sourceLayer === "building") return palette.building;
  if (sourceLayer === "park") return palette.park;
  if (sourceLayer === "landcover") {
    if (/wood|forest/.test(id)) return palette.wood;
    if (/grass/.test(id)) return palette.grass;
    if (/sand/.test(id)) return palette.sand;
    if (/ice/.test(id)) return palette.ice;
    return palette.land;
  }
  if (sourceLayer === "landuse") {
    if (/residential/.test(id)) return palette.residential;
    if (/hospital|school|pitch|cemetery/.test(id)) return palette.facility;
    return palette.land;
  }
  if (sourceLayer === "aeroway") return palette.aeroway;
  return palette.land;
}

function lineColor(layer: Record<string, any>, palette: Palette): string {
  const sourceLayer = String(layer["source-layer"] ?? "");
  const id = String(layer.id ?? "");
  if (sourceLayer === "waterway") return palette.waterLine;
  if (sourceLayer === "boundary") return palette.boundary;
  if (sourceLayer === "park") return palette.parkLine;
  if (sourceLayer === "aeroway") return palette.aeroway;
  if (sourceLayer === "transportation") {
    if (/casing|outline/.test(id)) return palette.roadCasing;
    if (/rail/.test(id)) return palette.rail;
    if (/motorway/.test(id)) return palette.motorway;
    if (/trunk/.test(id)) return palette.trunk;
    if (/primary/.test(id)) return palette.primary;
    if (/secondary/.test(id)) return palette.secondary;
    return palette.minor;
  }
  return palette.border;
}

function themedStyle(base: Record<string, any>, palette: Palette): StyleSpecification {
  const style = JSON.parse(JSON.stringify(base)) as Record<string, any>;
  style.name = `秦迹 · ${palette.name}`;
  const layers: Record<string, any>[] = Array.isArray(style.layers) ? style.layers : [];

  for (const layer of layers) {
    const paint = layer.paint ?? {};
    if (layer.type === "background") {
      layer.paint = { ...paint, "background-color": palette.bg };
      continue;
    }
    if (layer.type === "fill") {
      layer.paint = { ...paint, "fill-color": fillColor(layer, palette) };
      if (paint["fill-outline-color"] !== undefined) {
        layer.paint["fill-outline-color"] = palette.landLine;
      }
      continue;
    }
    if (layer.type === "fill-extrusion") {
      layer.paint = {
        ...paint,
        "fill-extrusion-color": fillColor(layer, palette),
      };
      continue;
    }
    if (layer.type === "line") {
      layer.paint = { ...paint, "line-color": lineColor(layer, palette) };
      continue;
    }
    if (layer.type === "symbol") {
      const nextPaint: Record<string, any> = {
        ...paint,
        "text-color": palette.text,
        "text-halo-color": palette.halo,
      };
      if (paint["text-halo-width"] !== undefined) {
        nextPaint["text-halo-width"] = palette.haloWidth;
      }
      if (paint["icon-color"] !== undefined) {
        nextPaint["icon-color"] = palette.icon;
      }
      layer.paint = nextPaint;
      continue;
    }
    if (layer.type === "circle") {
      layer.paint = {
        ...paint,
        "circle-color": palette.icon,
        "circle-stroke-color": palette.halo,
      };
    }
  }

  return style as StyleSpecification;
}

function historyStyle(
  base: Record<string, any>,
  dynasty: HistoryDynasty,
): StyleSpecification {
  const style = themedStyle(base, HISTORY_PALETTE) as Record<string, any>;
  const territory = HISTORY_TERRITORY[dynasty];
  const divisions = HISTORY_DIVISIONS[dynasty];
  style.name = `秦迹 · ${territory.name}朝疆域`;
  style.sources = style.sources ?? {};

  const layers: Record<string, any>[] = Array.isArray(style.layers)
    ? style.layers
    : [];

  // 历史图层只保留山川、流域：隐藏现代道路、建筑、地名与行政边界。
  for (const layer of layers) {
    const sourceLayer = String(layer["source-layer"] ?? "");
    let hide = false;
    if (layer.type === "symbol" || layer.type === "circle") hide = true;
    else if (layer.type === "fill-extrusion") hide = true;
    else if (layer.type === "fill") {
      hide = [
        "building",
        "aeroway",
        "landuse",
        "park",
        "transportation",
      ].includes(sourceLayer);
    } else if (layer.type === "line") {
      hide = ["transportation", "aeroway", "boundary", "building"].includes(
        sourceLayer,
      );
    }
    if (hide) {
      layer.layout = { ...(layer.layout ?? {}), visibility: "none" };
    }
  }

  // 山体阴影打底，让山川起伏可见。
  style.sources["history-hillshade"] = {
    type: "raster",
    tiles: [
      "https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}",
    ],
    tileSize: 256,
    maxzoom: 16,
    attribution: "Esri World Hillshade",
  };

  const divisionFeatures = divisions.borders.map((line) => ({
    type: "Feature" as const,
    properties: { kind: "division" },
    geometry: {
      type: "LineString" as const,
      coordinates: line,
    },
  }));

  const divisionPlaces = divisions.places.map((place) => ({
    type: "Feature" as const,
    properties: { kind: "division-name", name: place.name },
    geometry: {
      type: "Point" as const,
      coordinates: place.at,
    },
  }));

  style.sources.history = {
    type: "geojson",
    data: {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { kind: "territory" },
          geometry: {
            type: "Polygon",
            coordinates: [territory.ring],
          },
        },
        ...divisionFeatures,
        ...divisionPlaces,
      ],
    },
  };

  const reliefFeatures = [
    ...MOUNTAIN_LABELS.filter((item) =>
      pointInDynasty(dynasty, item.at[0], item.at[1]),
    ).map((item) => ({
      type: "Feature" as const,
      properties: { kind: "mountain", name: item.name },
      geometry: {
        type: "Point" as const,
        coordinates: item.at,
      },
    })),
    ...RIVER_LABELS.filter((item) =>
      pointInDynasty(dynasty, item.at[0], item.at[1]),
    ).map((item) => ({
      type: "Feature" as const,
      properties: { kind: "river", name: item.names[dynasty] },
      geometry: {
        type: "Point" as const,
        coordinates: item.at,
      },
    })),
  ];

  style.sources["history-relief"] = {
    type: "geojson",
    data: { type: "FeatureCollection", features: reliefFeatures },
  };

  const firstSymbol = layers.findIndex((layer) => layer.type === "symbol");
  const insertAt = firstSymbol < 0 ? layers.length : firstSymbol;

  layers.splice(
    insertAt,
    0,
    {
      id: "history-hillshade",
      type: "raster",
      source: "history-hillshade",
      paint: {
        "raster-opacity": 0.34,
        "raster-saturation": -0.6,
        "raster-contrast": 0.05,
        "raster-brightness-min": 0.15,
        "raster-brightness-max": 0.95,
      },
    },
    {
      id: "history-fill",
      type: "fill",
      source: "history",
      filter: ["==", "$type", "Polygon"],
      paint: {
        "fill-color": territory.color,
        "fill-opacity": 0.14,
        "fill-outline-color": territory.border,
      },
    },
    {
      id: "history-divisions",
      type: "line",
      source: "history",
      filter: ["==", "kind", "division"],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": territory.border,
        "line-width": 1,
        "line-opacity": 0.5,
        "line-dasharray": [2, 2],
      },
    },
    {
      id: "history-border",
      type: "line",
      source: "history",
      filter: ["==", "$type", "Polygon"],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": territory.border,
        "line-width": 2.2,
        "line-dasharray": [3, 1.6],
        "line-opacity": 0.9,
      },
    },
  );

  layers.push(
    {
      id: "history-division-labels",
      type: "symbol",
      source: "history",
      filter: ["==", "kind", "division-name"],
      layout: {
        "text-field": ["get", "name"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 3, 10, 7, 13],
        "text-font": ["Noto Sans Regular"],
        "text-letter-spacing": 0.08,
        "text-padding": 6,
        "symbol-sort-key": 0,
      },
      paint: {
        "text-color": territory.border,
        "text-halo-color": "#f6eeda",
        "text-halo-width": 1.8,
        "text-opacity": 0.9,
      },
    },
    {
      id: "history-mountain-labels",
      type: "symbol",
      source: "history-relief",
      filter: ["==", "kind", "mountain"],
      layout: {
        "text-field": ["get", "name"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 3, 9.5, 7, 12],
        "text-font": ["Noto Sans Regular"],
        "text-letter-spacing": 0.18,
        "symbol-sort-key": 5,
      },
      paint: {
        "text-color": "#6b5a40",
        "text-halo-color": "#f6eeda",
        "text-halo-width": 1.4,
        "text-opacity": 0.85,
      },
    },
    {
      id: "history-river-labels",
      type: "symbol",
      source: "history-relief",
      filter: ["==", "kind", "river"],
      layout: {
        "text-field": ["get", "name"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 3, 9.5, 7, 12],
        "text-font": ["Noto Sans Italic"],
        "text-letter-spacing": 0.08,
        "symbol-sort-key": 4,
      },
      paint: {
        "text-color": "#54736e",
        "text-halo-color": "#f6eeda",
        "text-halo-width": 1.4,
        "text-opacity": 0.9,
      },
    },
  );

  style.layers = layers;
  return style as StyleSpecification;
}

export async function resolveMapStyle(
  id: MapStyleId,
  dynasty: HistoryDynasty = currentDynasty,
  online = typeof navigator === "undefined" ? true : navigator.onLine,
): Promise<string | StyleSpecification> {
  if (id === "street") return LIBERTY_URL;
  if (id === "night") return DARK_URL;
  if (id === "terrain") return TERRAIN_STYLE;
  if (id === "offline") return offlineStyle(online);
  const base = await loadBaseStyle();
  if (id === "game") return themedStyle(base, GAME_PALETTE);
  return historyStyle(base, dynasty);
}
