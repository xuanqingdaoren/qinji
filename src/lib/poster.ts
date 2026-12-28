import type { EggSign, Track } from "../types";
import {
  ACTIVITY_LABEL,
  formatDateTime,
  formatDistance,
  formatDuration,
  formatSpeed,
} from "./format";
import { projectRoute, routeBounds } from "./route";

const PAPER = "#F4F0E6";
const CARD = "#FFFCF4";
const INK = "#1C211D";
const MUTED = "#7B8177";
const GREEN = "#2E6B4F";
const FONT = '"PingFang SC", "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif';
const SERIF = '"Songti SC", "Noto Serif SC", "Source Han Serif SC", serif';

const TONES: Record<string, { bg: string; ink: string; line: string }> = {
  forest: { bg: "#2E6B4F", ink: "#F4F0E6", line: "#79A48D" },
  clay: { bg: "#B45F38", ink: "#FFF7ED", line: "#E3A07F" },
  amber: { bg: "#C08A2E", ink: "#2F2410", line: "#E9C982" },
  indigo: { bg: "#39476A", ink: "#F1F3F8", line: "#8E9BBB" },
};

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawContour(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.save();
  ctx.strokeStyle = "rgba(46, 107, 79, 0.07)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 7; i += 1) {
    ctx.beginPath();
    const base = height * 0.12 + i * height * 0.13;
    ctx.moveTo(-40, base);
    ctx.bezierCurveTo(
      width * 0.25,
      base - 90 - i * 12,
      width * 0.62,
      base + 70 + i * 8,
      width + 40,
      base - 30,
    );
    ctx.stroke();
  }
  ctx.restore();
}

export interface StickerPlacement {
  x: number;
  y: number;
  scale: number;
  opacity?: number;
}

export interface PosterOptions {
  layout?: "mask" | "sticker";
  sticker?: StickerPlacement;
  eggStyle?: EggStyle;
}

function drawRoutePanel(
  ctx: CanvasRenderingContext2D,
  track: Track,
  x: number,
  y: number,
  width: number,
  height: number,
  panelFill: string,
  onPhoto = false,
): void {
  ctx.save();
  roundedRect(ctx, x, y, width, height, 34);
  ctx.fillStyle = panelFill;
  ctx.fill();
  ctx.clip();

  ctx.strokeStyle = onPhoto
    ? "rgba(247, 243, 232, 0.07)"
    : "rgba(28, 33, 29, 0.06)";
  ctx.lineWidth = 1;
  const step = 52;
  for (let gx = x + step; gx < x + width; gx += step) {
    ctx.beginPath();
    ctx.moveTo(gx, y);
    ctx.lineTo(gx, y + height);
    ctx.stroke();
  }
  for (let gy = y + step; gy < y + height; gy += step) {
    ctx.beginPath();
    ctx.moveTo(x, gy);
    ctx.lineTo(x + width, gy);
    ctx.stroke();
  }

  const points = track.points;
  if (points.length > 0) {
    const projected = projectRoute(points, width, height, 74);
    ctx.translate(x, y);

    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(projected[0].x, projected[0].y);
    for (let i = 1; i < projected.length; i += 1) {
      const current = projected[i];
      const previous = projected[i - 1];
      const midX = (previous.x + current.x) / 2;
      const midY = (previous.y + current.y) / 2;
      ctx.quadraticCurveTo(previous.x, previous.y, midX, midY);
    }
    const last = projected[projected.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.strokeStyle = onPhoto
      ? "rgba(247, 243, 232, 0.24)"
      : "rgba(46, 107, 79, 0.18)";
    ctx.lineWidth = 20;
    ctx.stroke();
    ctx.strokeStyle = onPhoto ? "#A8D8BE" : GREEN;
    ctx.lineWidth = 8;
    ctx.stroke();

    const start = projected[0];
    ctx.fillStyle = onPhoto ? "rgba(16, 20, 16, 0.7)" : CARD;
    ctx.strokeStyle = onPhoto ? "#F7F3E8" : GREEN;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(start.x, start.y, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#C46A3F";
    ctx.beginPath();
    ctx.arc(last.x, last.y, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = CARD;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.translate(-x, -y);
  }

  const bounds = routeBounds(points);
  if (points.length > 0) {
    ctx.fillStyle = onPhoto
      ? "rgba(247, 243, 232, 0.55)"
      : "rgba(28, 33, 29, 0.4)";
    ctx.font = `500 20px ${FONT}`;
    ctx.textAlign = "left";
    ctx.fillText(
      `${bounds.minLat.toFixed(3)}°N · ${bounds.minLon.toFixed(3)}°E`,
      x + 30,
      y + height - 26,
    );
  } else {
    ctx.fillStyle = onPhoto ? "rgba(247, 243, 232, 0.6)" : MUTED;
    ctx.font = `500 24px ${FONT}`;
    ctx.textAlign = "center";
    ctx.fillText("这段轨迹还没有坐标", x + width / 2, y + height / 2);
  }

  ctx.restore();
  ctx.strokeStyle = onPhoto
    ? "rgba(247, 243, 232, 0.18)"
    : "rgba(28, 33, 29, 0.08)";
  ctx.lineWidth = 1;
  roundedRect(ctx, x, y, width, height, 34);
  ctx.stroke();
}

export type EggStyle = "classic" | "glass" | "plate";

function drawEgg(
  ctx: CanvasRenderingContext2D,
  egg: EggSign,
  x: number,
  y: number,
  width: number,
  height: number,
  style: EggStyle = "classic",
): void {
  const tone = TONES[egg.tone] ?? TONES.forest;

  if (style === "glass") {
    ctx.save();
    ctx.shadowColor = "rgba(20, 30, 24, 0.25)";
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    roundedRect(ctx, x, y, width, height, 30);
    const glass = ctx.createLinearGradient(x, y, x + width, y + height);
    glass.addColorStop(0, "rgba(255, 255, 255, 0.66)");
    glass.addColorStop(0.55, "rgba(240, 248, 243, 0.34)");
    glass.addColorStop(1, "rgba(220, 236, 228, 0.42)");
    ctx.fillStyle = glass;
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundedRect(ctx, x, y, width, height, 30);
    ctx.clip();
    const sheen = ctx.createLinearGradient(x, y, x + width * 0.7, y + height);
    sheen.addColorStop(0, "rgba(255, 255, 255, 0.55)");
    sheen.addColorStop(0.5, "rgba(255, 255, 255, 0.08)");
    sheen.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = sheen;
    ctx.fillRect(x, y, width, height);
    ctx.restore();

    roundedRect(ctx, x, y, width, height, 30);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
    ctx.lineWidth = 2;
    ctx.stroke();
    roundedRect(ctx, x + 10, y + 10, width - 20, height - 20, 22);
    ctx.strokeStyle = "rgba(46, 107, 79, 0.22)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = "rgba(46, 107, 79, 0.82)";
    ctx.textAlign = "left";
    ctx.font = `600 18px ${FONT}`;
    ctx.fillText("彩蛋路牌 · GLASS", x + 44, y + 56);

    ctx.fillStyle = "#17241C";
    ctx.font = `700 48px ${SERIF}`;
    ctx.fillText(egg.title, x + 44, y + 122);

    ctx.fillStyle = "rgba(30, 48, 38, 0.78)";
    ctx.font = `400 22px ${FONT}`;
    ctx.fillText(egg.subtitle, x + 44, y + 164);

    ctx.strokeStyle = "rgba(46, 107, 79, 0.4)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + width - 132, y + height / 2 - 24);
    ctx.lineTo(x + width - 132, y + height / 2 + 24);
    ctx.stroke();
    return;
  }

  if (style === "plate") {
    ctx.save();
    ctx.shadowColor = "rgba(9, 26, 58, 0.3)";
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 8;
    roundedRect(ctx, x, y, width, height, 26);
    const plate = ctx.createLinearGradient(x, y, x, y + height);
    plate.addColorStop(0, "#2B64B4");
    plate.addColorStop(1, "#163F82");
    ctx.fillStyle = plate;
    ctx.fill();
    ctx.restore();

    roundedRect(ctx, x + 10, y + 10, width - 20, height - 20, 20);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.88)";
    ctx.lineWidth = 3;
    ctx.stroke();

    // 车牌铆钉
    for (const boltX of [x + 32, x + width - 32]) {
      const bolt = ctx.createRadialGradient(boltX - 2, y + 26, 1, boltX, y + 28, 10);
      bolt.addColorStop(0, "#F8FBFF");
      bolt.addColorStop(1, "#9FB3CC");
      ctx.fillStyle = bolt;
      ctx.beginPath();
      ctx.arc(boltX, y + 28, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(12, 32, 64, 0.5)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(boltX - 4, y + 28);
      ctx.lineTo(boltX + 4, y + 28);
      ctx.stroke();
    }

    ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
    ctx.textAlign = "left";
    ctx.font = `600 17px ${FONT}`;
    ctx.fillText("QINJI · 彩蛋路牌", x + 64, y + 56);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = `700 52px ${FONT}`;
    ctx.fillText(egg.title, x + 64, y + 126);

    ctx.fillStyle = "rgba(255, 255, 255, 0.82)";
    ctx.font = `400 21px ${FONT}`;
    ctx.fillText(egg.subtitle, x + 64, y + 168);

    ctx.textAlign = "right";
    ctx.fillStyle = "rgba(255, 255, 255, 0.7)";
    ctx.font = `600 16px ${FONT}`;
    ctx.fillText("秦迹", x + width - 44, y + height - 30);
    ctx.restore();
    return;
  }

  ctx.save();
  roundedRect(ctx, x, y, width, height, 30);
  ctx.fillStyle = tone.bg;
  ctx.fill();

  roundedRect(ctx, x + 14, y + 14, width - 28, height - 28, 22);
  ctx.strokeStyle = tone.line;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = tone.ink;
  ctx.textAlign = "left";
  ctx.font = `600 18px ${FONT}`;
  ctx.globalAlpha = 0.72;
  ctx.fillText("彩蛋路牌 · OUTRLINE", x + 44, y + 56);
  ctx.globalAlpha = 1;

  ctx.font = `700 48px ${SERIF}`;
  ctx.fillText(egg.title, x + 44, y + 122);

  ctx.font = `400 22px ${FONT}`;
  ctx.globalAlpha = 0.82;
  ctx.fillText(egg.subtitle, x + 44, y + 164);
  ctx.globalAlpha = 1;

  ctx.strokeStyle = tone.ink;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(x + width - 78, y + height / 2, 26, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + width - 78, y + height / 2 - 34);
  ctx.lineTo(x + width - 78, y + height / 2 + 34);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.restore();
}

function drawStickerCard(
  ctx: CanvasRenderingContext2D,
  track: Track,
  x: number,
  y: number,
  size: number,
  opacity = 1,
): void {
  const pad = size * 0.075;
  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.max(0.1, opacity));

  const innerWidth = size - pad * 2;
  const routeHeight = size * 0.55;
  const routeTop = y + pad + size * 0.04;
  const points = track.points;
  if (points.length > 0) {
    const projected = projectRoute(points, innerWidth, routeHeight, size * 0.06);
    ctx.save();
    ctx.translate(x + pad, routeTop);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(projected[0].x, projected[0].y);
    for (let index = 1; index < projected.length; index += 1) {
      const current = projected[index];
      const previous = projected[index - 1];
      ctx.quadraticCurveTo(
        previous.x,
        previous.y,
        (previous.x + current.x) / 2,
        (previous.y + current.y) / 2,
      );
    }
    const last = projected[projected.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.strokeStyle = "rgba(10, 14, 11, 0.45)";
    ctx.lineWidth = size * 0.04;
    ctx.stroke();
    ctx.strokeStyle = "#A8D8BE";
    ctx.lineWidth = size * 0.014;
    ctx.stroke();

    ctx.shadowColor = "rgba(0, 0, 0, 0.5)";
    ctx.shadowBlur = size * 0.012;
    ctx.fillStyle = "rgba(16, 20, 16, 0.75)";
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = size * 0.008;
    ctx.beginPath();
    ctx.arc(projected[0].x, projected[0].y, size * 0.018, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#C46A3F";
    ctx.beginPath();
    ctx.arc(last.x, last.y, size * 0.02, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else {
    ctx.fillStyle = "rgba(244, 240, 230, 0.8)";
    ctx.font = `500 ${size * 0.045}px ${FONT}`;
    ctx.textAlign = "center";
    ctx.fillText("暂无轨迹坐标", x + size / 2, routeTop + routeHeight / 2);
  }

  const statsTop = y + size * 0.72;
  ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
  ctx.shadowBlur = size * 0.014;
  ctx.shadowOffsetY = size * 0.004;
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(244, 240, 230, 0.74)";
  ctx.font = `600 ${size * 0.038}px ${FONT}`;
  ctx.fillText(`秦迹 · ${ACTIVITY_LABEL[track.activity]}`, x + pad, statsTop);

  ctx.fillStyle = PAPER;
  ctx.font = `700 ${size * 0.105}px ${SERIF}`;
  ctx.fillText(formatDistance(track.distanceM, 2), x + pad, statsTop + size * 0.095);

  ctx.fillStyle = "rgba(244, 240, 230, 0.78)";
  ctx.font = `500 ${size * 0.038}px ${FONT}`;
  ctx.fillText(
    `${formatDuration(track.durationS)} · ${formatSpeed(track.avgSpeed)} km/h`,
    x + pad,
    statsTop + size * 0.14,
  );

  ctx.textAlign = "right";
  ctx.fillStyle = "#A8D8BE";
  ctx.font = `600 ${size * 0.034}px ${FONT}`;
  ctx.fillText("OUTRLINE", x + size - pad, statsTop + size * 0.14);
  ctx.restore();
}

export async function renderRouteSticker(track: Track, size = 640): Promise<string> {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建贴纸画布");
  drawStickerCard(ctx, track, 0, 0, size);
  return canvas.toDataURL("image/png");
}

function mimeFromDataUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = /^data:([^;,]+)/i.exec(url.trim());
  return match ? match[1].toLowerCase() : null;
}

function exportCanvas(canvas: HTMLCanvasElement, mime: string | null): string {
  if (mime === "image/jpeg") return canvas.toDataURL("image/jpeg", 0.96);
  if (mime === "image/webp") return canvas.toDataURL("image/webp", 0.96);
  return canvas.toDataURL("image/png");
}

export async function renderPoster(
  track: Track,
  egg: EggSign | null,
  photoUrl?: string | null,
  options: PosterOptions = {},
): Promise<string> {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }
  // 设计稿坐标（1080×1440）；有照片时画布按原图尺寸与原始比例输出
  const width = 1080;
  const height = 1440;

  let photo: HTMLImageElement | null = null;
  if (photoUrl) {
    photo = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("照片读取失败"));
      image.src = photoUrl;
    });
  }

  const photoMime = photo ? mimeFromDataUrl(photoUrl) : null;
  const canvasWidth = photo ? Math.max(1, photo.naturalWidth || photo.width) : width;
  const canvasHeight = photo ? Math.max(1, photo.naturalHeight || photo.height) : height;
  const canvas = document.createElement("canvas");
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建海报画布");

  if (photo && options.layout === "sticker") {
    ctx.drawImage(photo, 0, 0, canvasWidth, canvasHeight);
    ctx.fillStyle = "rgba(16, 20, 16, 0.12)";
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
    const placement = options.sticker ?? {
      x: 0.5,
      y: 0.62,
      scale: 0.62,
      opacity: 1,
    };
    const size = Math.min(canvasWidth, canvasHeight) * Math.min(0.9, Math.max(0.3, placement.scale));
    const centerX = canvasWidth * Math.min(0.94, Math.max(0.06, placement.x));
    const centerY = canvasHeight * Math.min(0.94, Math.max(0.06, placement.y));
    drawStickerCard(
      ctx,
      track,
      centerX - size / 2,
      centerY - size / 2,
      size,
      placement.opacity ?? 1,
    );
    return exportCanvas(canvas, photoMime);
  }

  const onPhoto = Boolean(photo);
  if (photo) {
    ctx.drawImage(photo, 0, 0, canvasWidth, canvasHeight);
    const gradient = ctx.createLinearGradient(0, 0, 0, canvasHeight);
    gradient.addColorStop(0, "rgba(16, 20, 16, 0.18)");
    gradient.addColorStop(0.42, "rgba(16, 20, 16, 0.28)");
    gradient.addColorStop(1, "rgba(16, 20, 16, 0.9)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
  } else {
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, width, height);
    drawContour(ctx, width, height);
  }

  if (photo) {
    // 文字、路线与路牌按设计稿等比缩放叠加到原图上，避免裁剪照片。
    // 竖图铺满宽度并底部对齐，横图按高度缩放后水平居中。
    let overlayScale = canvasWidth / width;
    let overlayX = 0;
    let overlayY = 0;
    const scaledHeight = height * overlayScale;
    if (scaledHeight > canvasHeight) {
      overlayScale = canvasHeight / height;
      overlayX = (canvasWidth - width * overlayScale) / 2;
      overlayY = 0;
    } else {
      overlayY = canvasHeight - scaledHeight;
    }
    ctx.save();
    ctx.translate(overlayX, overlayY);
    ctx.scale(overlayScale, overlayScale);
  }

  const ink = onPhoto ? "#F7F3E8" : INK;
  const muted = onPhoto ? "rgba(247, 243, 232, 0.68)" : MUTED;

  // 顶部品牌
  ctx.textAlign = "left";
  ctx.fillStyle = ink;
  ctx.font = `700 40px ${SERIF}`;
  ctx.fillText("秦迹", 72, 108);
  ctx.font = `600 18px ${FONT}`;
  ctx.fillStyle = muted;
  ctx.fillText("QINJI · 轨迹收藏夹", 72, 142);

  ctx.textAlign = "right";
  ctx.font = `500 22px ${FONT}`;
  ctx.fillText(formatDateTime(track.startedAt), width - 72, 112);

  // 地图面板
  drawRoutePanel(
    ctx,
    track,
    72,
    196,
    width - 144,
    560,
    onPhoto ? "rgba(12, 16, 13, 0.36)" : CARD,
    onPhoto,
  );

  const activityText = `${ACTIVITY_LABEL[track.activity]} · ${formatDateLabel(
    track.startedAt,
  )}`;
  ctx.textAlign = "left";
  ctx.fillStyle = muted;
  ctx.font = `500 22px ${FONT}`;
  ctx.fillText(activityText, 76, 818);

  ctx.fillStyle = ink;
  ctx.font = `700 56px ${SERIF}`;
  const title = track.name.length > 13 ? `${track.name.slice(0, 13)}…` : track.name;
  ctx.fillText(title, 72, 884);

  // 核心数据
  const columns = [
    { label: "里程", value: formatDistance(track.distanceM, 2) },
    { label: "时长", value: formatDuration(track.durationS) },
    { label: "均速", value: `${formatSpeed(track.avgSpeed)} km/h` },
  ];
  columns.forEach((column, index) => {
    const columnX = 72 + index * 312;
    ctx.fillStyle = muted;
    ctx.font = `500 21px ${FONT}`;
    ctx.fillText(column.label, columnX, 956);
    ctx.fillStyle = ink;
    ctx.font = `600 34px ${FONT}`;
    ctx.fillText(column.value, columnX, 1004);
  });

  // 彩蛋路牌
  if (egg) {
    drawEgg(ctx, egg, 72, 1064, width - 144, 232, options.eggStyle ?? "classic");
  } else {
    ctx.strokeStyle = onPhoto ? "rgba(247, 243, 232, 0.35)" : "rgba(28, 33, 29, 0.18)";
    ctx.setLineDash([10, 10]);
    roundedRect(ctx, 72, 1064, width - 144, 232, 30);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = muted;
    ctx.font = `500 24px ${FONT}`;
    ctx.textAlign = "center";
    ctx.fillText("再走远一点，会遇见一块路牌", width / 2, 1188);
  }

  ctx.textAlign = "left";
  ctx.fillStyle = muted;
  ctx.font = `400 22px ${FONT}`;
  ctx.fillText("每一次出发，都值得收藏。", 72, 1362);
  ctx.textAlign = "right";
  ctx.font = `600 20px ${FONT}`;
  ctx.fillText("秦迹 OUTRLINE", width - 72, 1362);

  if (photo) ctx.restore();
  return exportCanvas(canvas, photoMime);
}

function formatDateLabel(ts: number): string {
  return new Date(ts).toLocaleDateString("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}
