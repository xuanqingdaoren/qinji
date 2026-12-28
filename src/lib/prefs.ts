import { useSyncExternalStore } from "react";

export type AppTheme = "paper" | "forest" | "clay" | "indigo";
export type Language = "zh" | "en";

export interface Prefs {
  theme: AppTheme;
  language: Language;
  nickname: string;
  avatar: string;
}

export const THEME_OPTIONS: Array<{
  id: AppTheme;
  label: string;
  labelEn: string;
  colors: [string, string, string];
}> = [
  { id: "paper", label: "纸墨", labelEn: "Paper", colors: ["#f4f0e6", "#2e6b4f", "#c46a3f"] },
  { id: "forest", label: "苍山", labelEn: "Forest", colors: ["#e9f0e6", "#2f6b45", "#b96a3c"] },
  { id: "clay", label: "赤陶", labelEn: "Terracotta", colors: ["#f6eee2", "#a85532", "#3f6b56"] },
  { id: "indigo", label: "夜岚", labelEn: "Indigo", colors: ["#eceff5", "#3d5378", "#c07a4a"] },
];

const STORAGE_KEY = "qinji.prefs.v1";
const DEFAULT_PREFS: Prefs = {
  theme: "paper",
  language: "zh",
  nickname: "",
  avatar: "",
};

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    const theme = THEME_OPTIONS.some((item) => item.id === parsed.theme)
      ? (parsed.theme as AppTheme)
      : DEFAULT_PREFS.theme;
    return {
      theme,
      language: parsed.language === "en" ? "en" : "zh",
      nickname: typeof parsed.nickname === "string" ? parsed.nickname.slice(0, 24) : "",
      avatar: typeof parsed.avatar === "string" ? parsed.avatar : "",
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

let current: Prefs = loadPrefs();
const listeners = new Set<() => void>();

function applyDom(): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = current.theme;
  document.documentElement.lang = current.language === "en" ? "en" : "zh-CN";
}

applyDom();

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

export function getPrefs(): Prefs {
  return current;
}

export function updatePrefs(patch: Partial<Prefs>): void {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // 存储空间不足时仍保留本次会话内的设置
  }
  applyDom();
  for (const listener of listeners) listener();
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  );
}

/** 根据当前语言挑选中英文文案。 */
export function useT(): (zh: string, en: string) => string {
  const { language } = usePrefs();
  return (zh: string, en: string) => (language === "en" ? en : zh);
}

export function pickText(zh: string, en: string): string {
  return current.language === "en" ? en : zh;
}

/** 将头像图片压缩为 200px 的方形图片，避免占用过多本地存储。 */
export function makeAvatarDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const source = typeof reader.result === "string" ? reader.result : "";
      if (!source) {
        reject(new Error("头像读取失败"));
        return;
      }
      const image = new Image();
      image.onload = () => {
        const size = 200;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("头像处理失败"));
          return;
        }
        const min = Math.min(image.naturalWidth, image.naturalHeight);
        const sx = (image.naturalWidth - min) / 2;
        const sy = (image.naturalHeight - min) / 2;
        ctx.drawImage(image, sx, sy, min, min, 0, 0, size, size);
        resolve(canvas.toDataURL("image/jpeg", 0.86));
      };
      image.onerror = () => reject(new Error("头像读取失败"));
      image.src = source;
    };
    reader.onerror = () => reject(new Error("头像读取失败"));
    reader.readAsDataURL(file);
  });
}
