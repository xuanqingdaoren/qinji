export type Activity = "walk" | "bike" | "moto" | "drive";

export interface TrackPoint {
  lat: number;
  lon: number;
  ele?: number | null;
  ts: number;
  speed?: number | null;
  accuracy?: number | null;
  heading?: number | null;
}

export interface TrackAnnotation {
  id: string;
  trackId: string;
  ts: number;
  lat: number;
  lon: number;
  photo: string;
  createdAt: number;
}

export interface TrackSummary {
  id: string;
  name: string;
  activity: Activity;
  startedAt: number;
  endedAt: number | null;
  distanceM: number;
  durationS: number;
  movingDurationS: number;
  avgSpeed: number;
  maxSpeed: number;
  elevationGain: number;
  pointCount: number;
  eggId: string | null;
  note: string | null;
  createdAt: number;
  pausedMs: number;
  pausedAt: number | null;
  preview: [number, number][];
}

export interface Track extends TrackSummary {
  points: TrackPoint[];
  /** 地图匹配后贴合街道的路线几何，JSON 字符串 [[lon, lat], ...] */
  routeGeometry?: string | null;
}

export interface TrackSnapshot {
  id: string;
  startedAt: number;
  distanceM: number;
  durationS: number;
  movingDurationS: number;
  avgSpeed: number;
  maxSpeed: number;
  elevationGain: number;
  pointCount: number;
  pausedMs: number;
  pausedAt: number | null;
  lastPoint?: TrackPoint | null;
}

export interface ActivityStats {
  activity: Activity;
  count: number;
  distanceM: number;
  durationS: number;
}

export interface GlobalStats {
  trackCount: number;
  totalDistanceM: number;
  totalDurationS: number;
  totalElevationGain: number;
  longestDistanceM: number;
  activities: ActivityStats[];
}

export type EggTone = "forest" | "clay" | "amber" | "indigo";

export interface EggSign {
  id: string;
  title: string;
  subtitle: string;
  tone: EggTone;
}
