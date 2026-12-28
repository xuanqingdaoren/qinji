import { useEffect, useRef, useState, type CSSProperties } from "react";
import { IconCheck, IconClose, IconShare, IconSpark } from "./Icons";
import { api, inTauri } from "../lib/api";
import {
  ACTIVITY_LABEL,
  formatDateTime,
  formatDistance,
  formatDuration,
} from "../lib/format";
import {
  renderPoster,
  renderRouteSticker,
  type EggStyle,
  type StickerPlacement,
} from "../lib/poster";
import type { EggSign, Track, TrackAnnotation } from "../types";

interface ShareSheetProps {
  track: Track;
  onClose: () => void;
  onToast: (message: string) => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function extFromDataUrl(url: string): string {
  const match = /^data:([^;,]+)/i.exec(url);
  const mime = match ? match[1].toLowerCase() : "";
  if (mime === "image/jpeg" || mime === "image/jpg") return "jpg";
  if (mime === "image/webp") return "webp";
  if (mime === "image/gif") return "png";
  return "png";
}

export default function ShareSheet({ track, onClose, onToast }: ShareSheetProps) {
  const [egg, setEgg] = useState<EggSign | null>(null);
  const [poster, setPoster] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoAspect, setPhotoAspect] = useState<number | null>(null);
  const [annotations, setAnnotations] = useState<TrackAnnotation[]>([]);
  const [sticker, setSticker] = useState<string | null>(null);
  const [mode, setMode] = useState<"mask" | "sticker">("mask");
  const [eggStyle, setEggStyle] = useState<EggStyle>("classic");
  const [placement, setPlacement] = useState<StickerPlacement>({
    x: 0.5,
    y: 0.62,
    scale: 0.6,
    opacity: 1,
  });
  const [building, setBuilding] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    x: number;
    y: number;
    pointerX: number;
    pointerY: number;
  } | null>(null);

  const stickerMode = mode === "sticker" && Boolean(photo);

  useEffect(() => {
    let cancelled = false;
    api
      .getEggs()
      .then((eggs) => {
        if (!cancelled) setEgg(eggs.find((item) => item.id === track.eggId) ?? null);
      })
      .catch(() => undefined);
    api
      .getAnnotations(track.id)
      .then((items) => {
        if (!cancelled) setAnnotations(items);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [track.eggId, track.id]);

  useEffect(() => {
    let cancelled = false;
    renderRouteSticker(track)
      .then((url) => {
        if (!cancelled) setSticker(url);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [track]);

  useEffect(() => {
    let cancelled = false;
    if (photo && mode === "sticker") {
      setPoster(null);
      setBuilding(false);
      return;
    }
    setBuilding(true);
    renderPoster(track, egg, photo, { layout: "mask", eggStyle })
      .then((url) => {
        if (!cancelled) setPoster(url);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          onToast(error instanceof Error ? error.message : "海报生成失败");
        }
      })
      .finally(() => {
        if (!cancelled) setBuilding(false);
      });
    return () => {
      cancelled = true;
    };
  }, [track, egg, photo, mode, eggStyle, onToast]);

  const applyPhoto = async (dataUrl: string) => {
    try {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("照片读取失败"));
        img.src = dataUrl;
      });
      const w = image.naturalWidth || image.width;
      const h = image.naturalHeight || image.height;
      setPhotoAspect(w > 0 && h > 0 ? w / h : null);
      setPhoto(dataUrl);
    } catch {
      onToast("照片读取失败");
    }
  };

  const pickPhoto = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        void applyPhoto(reader.result);
      } else {
        onToast("照片读取失败");
      }
    };
    reader.onerror = () => onToast("照片读取失败");
    reader.readAsDataURL(file);
  };

  const savePosterData = async (data: string) => {
    if (inTauri) {
      const path = await api.savePoster(data, track.name);
      onToast(`海报已保存：${path}`);
    } else {
      const anchor = document.createElement("a");
      anchor.href = data;
      anchor.download = `${track.name}.${extFromDataUrl(data)}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      onToast("海报已开始下载");
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const data = stickerMode
        ? await renderPoster(track, egg, photo, {
            layout: "sticker",
            sticker: placement,
          })
        : poster;
      if (!data) return;
      await savePosterData(data);
    } catch (error) {
      onToast(error instanceof Error ? error.message : "海报保存失败");
    } finally {
      setSaving(false);
    }
  };

  const copyText = async () => {
    const lines = [
      `秦迹 · ${track.name}`,
      `${ACTIVITY_LABEL[track.activity]} · ${formatDateTime(track.startedAt)}`,
      `${formatDistance(track.distanceM)} · ${formatDuration(track.durationS)}`,
      egg ? `彩蛋路牌「${egg.title}」` : "",
      "每一次出发，都值得收藏。",
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onToast("复制失败，请手动选择文字");
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div
        className="share-sheet"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="分享轨迹"
      >
        <div className="sheet-grabber" />
        <header className="sheet-head">
          <div>
            <p className="eyebrow">分享轨迹</p>
            <h2>把沿途，寄给朋友。</h2>
          </div>
          <button type="button" className="round-btn light" onClick={onClose} aria-label="关闭">
            <IconClose size={19} />
          </button>
        </header>

        {stickerMode ? (
          <div
            className="sticker-stage"
            ref={stageRef}
            style={
              photoAspect
                ? ({
                    "--photo-aspect": String(photoAspect),
                    aspectRatio: String(photoAspect),
                  } as CSSProperties)
                : undefined
            }
          >
            <img className="sticker-bg" src={photo ?? ""} alt="分享照片" />
            {sticker && (
              <img
                className="sticker-layer"
                src={sticker}
                alt="路线贴纸"
                draggable={false}
                style={{
                  left: `${placement.x * 100}%`,
                  top: `${placement.y * 100}%`,
                  width: `${placement.scale * 100}%`,
                  opacity: placement.opacity ?? 1,
                }}
                onPointerDown={(event) => {
                  event.preventDefault();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  dragRef.current = {
                    x: placement.x,
                    y: placement.y,
                    pointerX: event.clientX,
                    pointerY: event.clientY,
                  };
                }}
                onPointerMove={(event) => {
                  const drag = dragRef.current;
                  const rect = stageRef.current?.getBoundingClientRect();
                  if (!drag || !rect) return;
                  setPlacement((current) => ({
                    ...current,
                    x: clamp(
                      drag.x + (event.clientX - drag.pointerX) / rect.width,
                      0.06,
                      0.94,
                    ),
                    y: clamp(
                      drag.y + (event.clientY - drag.pointerY) / rect.height,
                      0.06,
                      0.94,
                    ),
                  }));
                }}
                onPointerUp={() => {
                  dragRef.current = null;
                }}
                onPointerCancel={() => {
                  dragRef.current = null;
                }}
              />
            )}
            <span className="sticker-tip">拖动贴纸调整位置</span>
          </div>
        ) : (
          <div className={`poster-preview ${photo ? "has-photo" : ""}`}>
            {building || !poster ? (
              <div className="poster-skeleton">
                <span>正在排版这一程…</span>
              </div>
            ) : (
              <img src={poster} alt={`${track.name} 的分享海报`} />
            )}
          </div>
        )}

        <div className="photo-row">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden-input"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void pickPhoto(file);
              event.target.value = "";
            }}
          />
          <button type="button" className="ghost-btn" onClick={() => fileRef.current?.click()}>
            换成自己的照片
          </button>
          {photo && (
            <button
              type="button"
              className="text-btn"
              onClick={() => {
                setPhoto(null);
                setPhotoAspect(null);
                setMode("mask");
              }}
            >
              移除照片
            </button>
          )}
        </div>

        {annotations.length > 0 && (
          <div className="share-anno-row">
            <span className="share-anno-label">或选轨迹标注</span>
            <div className="share-anno-list">
              {annotations.map((annotation) => (
                <button
                  type="button"
                  key={annotation.id}
                  className={`share-anno ${photo === annotation.photo ? "active" : ""}`}
                  onClick={() => void applyPhoto(annotation.photo)}
                  aria-label="使用这张标注照片"
                >
                  <img src={annotation.photo} alt="" />
                </button>
              ))}
            </div>
          </div>
        )}

        {photo && (
          <div className="share-modes">
            <button
              type="button"
              className={mode === "mask" ? "active" : ""}
              onClick={() => setMode("mask")}
            >
              暗色蒙版
            </button>
            <button
              type="button"
              className={mode === "sticker" ? "active" : ""}
              onClick={() => setMode("sticker")}
            >
              自由贴纸
            </button>
          </div>
        )}

        {egg && !stickerMode && (
          <div className="egg-styles">
            {(
              [
                ["classic", "经典"],
                ["glass", "玻璃"],
                ["plate", "车牌"],
              ] as Array<[EggStyle, string]>
            ).map(([value, label]) => (
              <button
                type="button"
                key={value}
                className={eggStyle === value ? "active" : ""}
                onClick={() => setEggStyle(value)}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {stickerMode && (
          <>
            <label className="sticker-scale">
              <span>贴纸大小</span>
              <input
                type="range"
                min="0.35"
                max="0.8"
                step="0.01"
                value={placement.scale}
                onChange={(event) =>
                  setPlacement((current) => ({
                    ...current,
                    scale: Number(event.target.value),
                  }))
                }
              />
            </label>
            <label className="sticker-scale">
              <span>透明度</span>
              <input
                type="range"
                min="0.2"
                max="1"
                step="0.05"
                value={placement.opacity ?? 1}
                onChange={(event) =>
                  setPlacement((current) => ({
                    ...current,
                    opacity: Number(event.target.value),
                  }))
                }
              />
            </label>
          </>
        )}

        <div className="sheet-actions">
          <button
            type="button"
            className="primary-btn"
            onClick={() => void save()}
            disabled={
              saving ||
              (stickerMode ? !sticker || !photo : !poster || building)
            }
          >
            <IconShare size={18} />
            {saving ? "保存中…" : "保存图片"}
          </button>
          <button type="button" className="secondary-btn" onClick={() => void copyText()}>
            {copied ? <IconCheck size={18} /> : <IconSpark size={18} />}
            {copied ? "已复制" : "复制文案"}
          </button>
        </div>

        <p className="sheet-footnote">
          {stickerMode
            ? "贴纸会按你摆放的位置合成到照片上，照片保留原始尺寸与格式，只在本机处理。"
            : "照片上方会覆盖一层暗色蒙版，路线、里程和时间直接写在照片上，保留原始尺寸与格式。"}
        </p>
      </div>
    </div>
  );
}
