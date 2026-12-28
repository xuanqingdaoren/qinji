import type { Activity } from "../types";
import { getPrefs } from "./prefs";

export const ACTIVITY_LABEL: Record<Activity, string> = {
  walk: "步行",
  bike: "骑行",
  moto: "摩托",
  drive: "驾车",
};

export const ACTIVITY_LABEL_EN: Record<Activity, string> = {
  walk: "Walk",
  bike: "Bike",
  moto: "Moto",
  drive: "Drive",
};

export const ACTIVITY_EN: Record<Activity, string> = {
  walk: "WALK",
  bike: "RIDE",
  moto: "MOTO",
  drive: "DRIVE",
};

export const ACTIVITY_COLOR: Record<Activity, string> = {
  walk: "#2E6B4F",
  bike: "#3C4A6B",
  moto: "#C46A3F",
  drive: "#8A6A3B",
};

export function formatDistance(meters: number, digits = 2): string {
  if (!Number.isFinite(meters)) return "0 m";
  if (meters >= 1000) {
    const km = meters / 1000;
    return `${km.toFixed(km >= 100 ? 0 : digits)} km`;
  }
  return `${Math.round(meters)} m`;
}

export function formatDistanceParts(meters: number): { value: string; unit: string } {
  if (meters >= 1000) {
    const km = meters / 1000;
    return { value: km.toFixed(km >= 100 ? 0 : 2), unit: "km" };
  }
  return { value: Math.round(meters).toString(), unit: "m" };
}

export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatDurationLong(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  if (getPrefs().language === "en") {
    return h > 0 ? `${h} h ${m} min` : `${m} min`;
  }
  if (h > 0) return `${h} 小时 ${m} 分`;
  return `${m} 分钟`;
}

export function formatSpeed(mps: number): string {
  if (!Number.isFinite(mps) || mps <= 0) return "0.0";
  return (mps * 3.6).toFixed(1);
}

export function formatPace(meters: number, seconds: number): string {
  if (meters < 30 || seconds <= 0) return "—";
  const secondsPerKm = seconds / (meters / 1000);
  if (!Number.isFinite(secondsPerKm) || secondsPerKm > 3600) return "—";
  const m = Math.floor(secondsPerKm / 60);
  const s = Math.round(secondsPerKm % 60);
  return `${m}'${String(s).padStart(2, "0")}"`;
}

const dateTimeFormatters = {
  zh: new Intl.DateTimeFormat("zh-CN", {
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }),
  en: new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }),
};

const dayFormatters = {
  zh: new Intl.DateTimeFormat("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "short",
  }),
  en: new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    weekday: "short",
  }),
};

export function formatDateTime(ts: number): string {
  const lang = getPrefs().language;
  return dateTimeFormatters[lang].format(new Date(ts));
}

export function formatDay(ts: number): string {
  const lang = getPrefs().language;
  return dayFormatters[lang].format(new Date(ts));
}

export function formatClock(ts: number): string {
  const lang = getPrefs().language;
  return new Date(ts).toLocaleTimeString(lang === "en" ? "en-US" : "zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

export function monthLabel(ts: number): string {
  const date = new Date(ts);
  if (getPrefs().language === "en") {
    return date.toLocaleDateString("en-US", { year: "numeric", month: "long" });
  }
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月`;
}

export function monthKey(ts: number): string {
  const date = new Date(ts);
  return `${date.getFullYear()}-${date.getMonth() + 1}`;
}

export function greeting(): string {
  const hour = new Date().getHours();
  if (getPrefs().language === "en") {
    if (hour < 6) return "Late night, the road still glows";
    if (hour < 11) return "Good morning, ready to head out?";
    if (hour < 14) return "Good afternoon, go for a walk?";
    if (hour < 18) return "Good afternoon, nice breeze";
    return "Good evening, take it slow";
  }
  if (hour < 6) return "夜深了，路还亮着";
  if (hour < 11) return "早上好，准备出发吗";
  if (hour < 14) return "中午好，去走走吗";
  if (hour < 18) return "下午好，风正好";
  return "晚上好，慢慢走";
}

export function activityLabel(activity: string): string {
  const key = (activity as Activity) ?? "walk";
  if (getPrefs().language === "en") return ACTIVITY_LABEL_EN[key] ?? "Walk";
  return ACTIVITY_LABEL[key] ?? "散步";
}
