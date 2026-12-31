import { useEffect, useMemo, useRef, useState } from "react";
import MapView from "../components/MapView";
import TrackCharts from "../components/TrackCharts";
import {
  ActivityIcon,
  IconBack,
  IconCheck,
  IconDownload,
  IconEdit,
  IconPause,
  IconPlay,
  IconShare,
  IconSpark,
  IconTrash,
} from "../components/Icons";
import { api, inTauri } from "../lib/api";
import {
  ACTIVITY_COLOR,
  ACTIVITY_LABEL,
  formatClock,
  formatDateTime,
  formatDistance,
  formatDuration,
  formatSpeed,
} from "../lib/format";
import { confirmDialog } from "../lib/confirm";
import { compressImage, readImageTime } from "../lib/exif";
import { parseRouteGeometry } from "../lib/mapMatch";
import type { EggSign, Track, TrackAnnotation, TrackPoint } from "../types";

interface DetailScreenProps {
  id: string;
  onClose: () => void;
  onChanged: () => void;
  onShare: (track: Track) => void;
  onToast: (message: string) => void;
}

const TONE_CLASS: Record<string, string> = {
  forest: "tone-forest",
  clay: "tone-clay",
  amber: "tone-amber",
  indigo: "tone-indigo",
};

function nearestPoint(points: TrackPoint[], ts: number): TrackPoint | null {
  let best: TrackPoint | null = null;
  let diff = Infinity;
  for (const point of points) {
    const current = Math.abs(point.ts - ts);
    if (current < diff) {
      diff = current;
      best = point;
    }
  }
  return best;
}

export default function DetailScreen({
  id,
  onClose,
  onChanged,
  onShare,
  onToast,
}: DetailScreenProps) {
  const [track, setTrack] = useState<Track | null>(null);
  const [egg, setEgg] = useState<EggSign | null>(null);
  const [annotations, setAnnotations] = useState<TrackAnnotation[]>([]);
  const [importingPhotos, setImportingPhotos] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [noteDraft, setNoteDraft] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const rafRef = useRef<number | null>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const routeGeometry = useMemo(
    () => parseRouteGeometry(track?.routeGeometry),
    [track?.routeGeometry],
  );

  useEffect(() => {
    let cancelled = false;
    setTrack(null);
    setError(null);
    setAnnotations([]);
    Promise.all([
      api.getTrack(id),
      api.getEggs(),
      api.getAnnotations(id).catch(() => [] as TrackAnnotation[]),
    ])
      .then(([nextTrack, eggs, nextAnnotations]) => {
        if (cancelled) return;
        setTrack(nextTrack);
        setNameDraft(nextTrack.name);
        setNoteDraft(nextTrack.note ?? "");
        setEgg(eggs.find((item) => item.id === nextTrack.eggId) ?? null);
        setAnnotations(nextAnnotations);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "轨迹读取失败");
      });
    return () => {
      cancelled = true;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [id]);

  useEffect(() => {
    if (!playing) return;
    const startValue = progress ?? 0;
    const remaining = Math.max(0.0001, 1 - startValue);
    const duration = Math.max(300, 9000 * remaining);
    const startedAt = performance.now();
    const tick = (now: number) => {
      const value = Math.min(
        1,
        startValue + ((now - startedAt) / duration) * remaining,
      );
      setProgress(value);
      if (value < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        setPlaying(false);
      }
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
    // 仅在播放状态切换时启动/停止动画，进度值通过闭包快照作为起点
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  const toggleReplay = () => {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (progress === null || progress >= 1) setProgress(0);
    setPlaying(true);
  };

  const addPhotoAnnotations = async (files: File[]) => {
    if (!track || files.length === 0) return;
    setImportingPhotos(true);
    setImportProgress({ done: 0, total: files.length });
    try {
      const added: TrackAnnotation[] = [];
      const failures: string[] = [];
      let mismatch = false;
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        setImportProgress({ done: index + 1, total: files.length });
        try {
          const ts = await readImageTime(file);
          const point = nearestPoint(track.points, ts);
          if (!point) throw new Error("轨迹中没有可用的路径点");
          if (Math.abs(point.ts - ts) > 30 * 60 * 1000) mismatch = true;
          const photo = await compressImage(file);
          let annotation: TrackAnnotation;
          try {
            annotation = await api.addAnnotation(
              track.id,
              ts,
              point.lat,
              point.lon,
              photo,
            );
          } catch {
            // 部分机型单次传递较大的图片数据会失败，压缩得更小后重试一次
            const smaller = await compressImage(file, 960, 0.7);
            annotation = await api.addAnnotation(
              track.id,
              ts,
              point.lat,
              point.lon,
              smaller,
            );
          }
          added.push(annotation);
        } catch (err) {
          const name = file.name || "图片";
          const reason = err instanceof Error ? err.message : "导入失败";
          failures.push(`${name}：${reason}`);
        }
      }
      if (added.length > 0) {
        setAnnotations((current) =>
          [...current, ...added].sort((a, b) => a.ts - b.ts),
        );
      }
      if (added.length === 0) {
        onToast(
          failures.length > 0
            ? `照片导入失败：${failures[0].slice(0, 80)}`
            : "没有找到可用的照片",
        );
        return;
      }
      if (failures.length > 0) {
        onToast(
          `已标注 ${added.length} 张，${failures.length} 张失败：${failures[0].slice(0, 60)}`,
        );
        return;
      }
      onToast(
        mismatch
          ? `已标注 ${added.length} 张照片，部分照片时间与轨迹相差较大`
          : `已标注 ${added.length} 张照片`,
      );
    } finally {
      setImportProgress(null);
      setImportingPhotos(false);
    }
  };

  const removeAnnotation = async (annotation: TrackAnnotation) => {
    try {
      await api.deleteAnnotation(annotation.id);
      setAnnotations((current) => current.filter((item) => item.id !== annotation.id));
      onToast("已删除这个标注");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "删除标注失败");
    }
  };

  const seekAnnotation = (annotation: TrackAnnotation) => {
    if (!track) return;
    const start = track.startedAt;
    const end =
      track.points[track.points.length - 1]?.ts ?? track.endedAt ?? start;
    if (end <= start) return;
    setPlaying(false);
    setProgress(Math.max(0, Math.min(1, (annotation.ts - start) / (end - start))));
  };

  const saveName = async () => {
    if (!track) return;
    const name = nameDraft.trim();
    if (!name) {
      onToast("名称不能为空");
      return;
    }
    if (name === track.name) {
      setEditingName(false);
      return;
    }
    try {
      const updated = await api.renameTrack(track.id, name);
      setTrack({ ...track, name: updated.name });
      setEditingName(false);
      onChanged();
      onToast("名称已更新");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "重命名失败");
    }
  };

  const saveNote = async () => {
    if (!track) return;
    setSavingNote(true);
    try {
      const updated = await api.updateNote(track.id, noteDraft);
      setTrack({ ...track, note: updated.note });
      onChanged();
      onToast(noteDraft.trim() ? "备注已保存" : "备注已清空");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "备注保存失败");
    } finally {
      setSavingNote(false);
    }
  };

  const exportGpx = async () => {
    if (!track) return;
    try {
      if (inTauri) {
        try {
          const { save } = await import("@tauri-apps/plugin-dialog");
          const path = await save({
            defaultPath: `${track.name}.gpx`,
            filters: [{ name: "GPX 轨迹", extensions: ["gpx"] }],
          });
          if (!path) return;
          await api.saveGpxFile(track.id, path);
          onToast("GPX 已导出");
          return;
        } catch {
          const path = await api.saveGpxToDocuments(track.id);
          onToast(`GPX 已保存到 ${path}`);
          return;
        }
      }
      await api.saveGpxFile(track.id, "");
      onToast("已开始下载 GPX");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "导出失败");
    }
  };

  const remove = async () => {
    if (!track) return;
    if (!(await confirmDialog(`删除「${track.name}」？删除后无法恢复。`))) return;
    try {
      await api.deleteTrack(track.id);
      onChanged();
      onClose();
      onToast("已删除这段轨迹");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "删除失败");
    }
  };

  if (error) {
    return (
      <div className="detail-screen">
        <div className="detail-topbar">
          <button type="button" className="round-btn light" onClick={onClose} aria-label="返回">
            <IconBack size={20} />
          </button>
        </div>
        <div className="empty-state detail-error">
          <h3>这段路暂时打不开</h3>
          <p>{error}</p>
          <button type="button" className="solid-btn" onClick={onClose}>
            返回收藏夹
          </button>
        </div>
      </div>
    );
  }

  if (!track) {
    return (
      <div className="detail-screen">
        <div className="detail-topbar">
          <button type="button" className="round-btn light" onClick={onClose} aria-label="返回">
            <IconBack size={20} />
          </button>
        </div>
        <div className="detail-loading">
          <div className="skeleton-card tall" />
        </div>
      </div>
    );
  }

  const stroke = ACTIVITY_COLOR[track.activity];

  return (
    <div className="detail-screen">
      <div className="detail-map">
        <MapView
          points={track.points}
          mode="detail"
          progress={progress}
          stroke={stroke}
          activity={track.activity}
          annotations={annotations}
          routeGeometry={routeGeometry}
        />
        <div className="detail-topbar">
          <button type="button" className="round-btn" onClick={onClose} aria-label="返回">
            <IconBack size={20} />
          </button>
          <div className="detail-top-actions">
            <button
              type="button"
              className="round-btn"
              onClick={() => onShare(track)}
              aria-label="分享"
            >
              <IconShare size={19} />
            </button>
          </div>
        </div>
      </div>

      <div className="detail-body">
        <div className="detail-activity" style={{ color: stroke }}>
          <ActivityIcon activity={track.activity} size={16} />
          <span>{ACTIVITY_LABEL[track.activity]}</span>
          <span className="detail-dot">·</span>
          <span>{formatDateTime(track.startedAt)}</span>
        </div>

        {editingName ? (
          <div className="name-editor">
            <input
              value={nameDraft}
              maxLength={60}
              autoFocus
              onChange={(event) => setNameDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void saveName();
                if (event.key === "Escape") setEditingName(false);
              }}
            />
            <button type="button" className="icon-ghost" onClick={() => void saveName()}>
              <IconCheck size={20} />
            </button>
          </div>
        ) : (
          <div className="detail-title-row">
            <h1>{track.name}</h1>
            <button
              type="button"
              className="icon-ghost"
              onClick={() => {
                setNameDraft(track.name);
                setEditingName(true);
              }}
              aria-label="修改名称"
            >
              <IconEdit size={18} />
            </button>
          </div>
        )}

        <div className="detail-stats">
          <div className="detail-stat">
            <span>里程</span>
            <strong>{formatDistance(track.distanceM)}</strong>
          </div>
          <div className="detail-stat">
            <span>时长</span>
            <strong>{formatDuration(track.durationS)}</strong>
          </div>
          <div className="detail-stat">
            <span>均速</span>
            <strong>
              {formatSpeed(track.avgSpeed)}
              <small> km/h</small>
            </strong>
          </div>
          <div className="detail-stat">
            <span>累计爬升</span>
            <strong>
              {Math.round(track.elevationGain)}
              <small> m</small>
            </strong>
          </div>
        </div>

        <div className="replay-bar">
          <button type="button" className="replay-btn" onClick={toggleReplay}>
            {playing ? <IconPause size={17} /> : <IconPlay size={17} />}
            <span>{playing ? "暂停回放" : "回放这一程"}</span>
          </button>
          <div className="replay-track">
            <span style={{ width: `${Math.round((progress ?? 0) * 100)}%`, background: stroke }} />
          </div>
          <span className="replay-time">
            {formatDuration(Math.round(track.durationS * (progress ?? 0)))}
          </span>
        </div>

        <TrackCharts points={track.points} />

        <section className="annotation-section">
          <div className="panel-head">
            <h2>照片标注</h2>
            <span>{annotations.length} 张</span>
          </div>
          <p className="annotation-hint">
            导入照片，按拍摄时间自动落在轨迹上；点照片可回看当时的位置。
          </p>
          <input
            ref={photoRef}
            type="file"
            accept="image/*,.heic,.heif"
            multiple
            className="hidden-input"
            onChange={(event) => {
              const input = event.currentTarget;
              const files = Array.from(input.files ?? []);
              if (files.length) {
                void addPhotoAnnotations(files).finally(() => {
                  input.value = "";
                });
              } else {
                input.value = "";
              }
            }}
          />
          <button
            type="button"
            className="ghost-btn annotation-import"
            disabled={importingPhotos}
            onClick={() => photoRef.current?.click()}
          >
            {importingPhotos
              ? importProgress
                ? `正在读取照片 ${importProgress.done}/${importProgress.total}…`
                : "正在读取照片…"
              : "导入照片并标注"}
          </button>

          {annotations.length > 0 ? (
            <div className="annotation-grid">
              {annotations.map((annotation) => (
                <div className="annotation-item" key={annotation.id}>
                  <button
                    type="button"
                    className="annotation-photo"
                    onClick={() => seekAnnotation(annotation)}
                    aria-label={`回看 ${formatClock(annotation.ts)} 的标注`}
                  >
                    <img src={annotation.photo} alt={`标注 ${formatClock(annotation.ts)}`} />
                  </button>
                  <span>{formatClock(annotation.ts)}</span>
                  <button
                    type="button"
                    className="annotation-remove"
                    onClick={() => void removeAnnotation(annotation)}
                    aria-label="删除这个标注"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="annotation-empty">还没有照片标注。</p>
          )}
        </section>

        {egg ? (
          <div className={`egg-detail ${TONE_CLASS[egg.tone] ?? "tone-forest"}`}>
            <div className="egg-pin">
              <span>彩蛋路牌</span>
              <IconSpark size={15} />
            </div>
            <strong>{egg.title}</strong>
            <p>{egg.subtitle}</p>
          </div>
        ) : (
          <div className="egg-detail empty">
            <IconSpark size={18} />
            <div>
              <strong>这一程还没有遇见路牌</strong>
              <p>再走远一点，下一次也许就有了。</p>
            </div>
          </div>
        )}

        <section className="note-section">
          <div className="panel-head">
            <h2>这一程的备注</h2>
            <span>{noteDraft.length} / 500</span>
          </div>
          <textarea
            value={noteDraft}
            maxLength={500}
            rows={3}
            placeholder="写下天气、同行的人，或一句想记住的话。"
            onChange={(event) => setNoteDraft(event.target.value)}
          />
          {noteDraft.trim() !== (track.note ?? "") && (
            <button
              type="button"
              className="solid-btn note-save"
              disabled={savingNote}
              onClick={() => void saveNote()}
            >
              {savingNote ? "保存中…" : "保存备注"}
            </button>
          )}
        </section>

        <div className="detail-actions">
          <button type="button" className="action-btn" onClick={() => onShare(track)}>
            <IconShare size={19} />
            <span>分享这一程</span>
          </button>
          <button type="button" className="action-btn" onClick={() => void exportGpx()}>
            <IconDownload size={19} />
            <span>导出 GPX</span>
          </button>
          <button type="button" className="action-btn danger" onClick={() => void remove()}>
            <IconTrash size={19} />
            <span>删除</span>
          </button>
        </div>

        <p className="detail-footnote">
          共 {track.pointCount} 个定位点 · 数据保存在本机
        </p>
      </div>
    </div>
  );
}
