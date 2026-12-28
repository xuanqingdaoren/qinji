import { useEffect, useMemo, useRef, useState } from "react";
import RouteThumb from "../components/RouteThumb";
import { ActivityIcon, IconImport, IconSearch, IconSpark } from "../components/Icons";
import { api } from "../lib/api";
import {
  ACTIVITY_COLOR,
  activityLabel,
  formatDistance,
  formatDuration,
  formatSpeed,
  formatDay,
  monthKey,
  monthLabel,
} from "../lib/format";
import { useT } from "../lib/prefs";
import type { Activity, TrackPoint, TrackSummary } from "../types";

interface TracksScreenProps {
  refreshKey: number;
  onOpen: (id: string) => void;
  onToast: (message: string) => void;
}

function previewPoints(track: TrackSummary): TrackPoint[] {
  return track.preview.map(([lat, lon], index) => ({
    lat,
    lon,
    ts: track.startedAt + index,
  }));
}

export default function TracksScreen({ refreshKey, onOpen, onToast }: TracksScreenProps) {
  const t = useT();
  const filters: Array<{ key: Activity | "all"; label: string }> = [
    { key: "all", label: t("全部", "All") },
    { key: "walk", label: t("步行", "Walk") },
    { key: "bike", label: t("骑行", "Bike") },
    { key: "moto", label: t("摩托", "Moto") },
    { key: "drive", label: t("驾车", "Drive") },
  ];
  const [tracks, setTracks] = useState<TrackSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Activity | "all">("all");
  const [importing, setImporting] = useState(false);
  const [localRefresh, setLocalRefresh] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(
      () => {
        api
          .listTracks(query, filter === "all" ? null : filter)
          .then((list) => {
            if (!cancelled) setTracks(list);
          })
          .catch((error: unknown) => {
            if (!cancelled) onToast(error instanceof Error ? error.message : t("读取轨迹失败", "Failed to load tracks"));
          })
          .finally(() => {
            if (!cancelled) setLoading(false);
          });
      },
      query ? 220 : 0,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, filter, refreshKey, localRefresh, onToast]);

  const groups = useMemo(() => {
    const map = new Map<string, { label: string; items: TrackSummary[] }>();
    for (const track of tracks) {
      const key = monthKey(track.startedAt);
      const group = map.get(key) ?? { label: monthLabel(track.startedAt), items: [] };
      group.items.push(track);
      map.set(key, group);
    }
    return Array.from(map.values());
  }, [tracks]);

  const totalDistance = tracks.reduce((sum, track) => sum + track.distanceM, 0);

  const finishImport = (track: { name: string }, message: string) => {
    onToast(`${message}：${track.name}`);
    setLocalRefresh((value) => value + 1);
  };

  const importFromFile = async (file: File) => {
    setImporting(true);
    try {
      const content = await file.text();
      const track = await api.importGpxText(
        content,
        file.name.replace(/\.gpx$/i, ""),
        filter === "all" ? "walk" : filter,
      );
      finishImport(track, t("已导入 GPX", "GPX imported"));
    } catch (error) {
      onToast(error instanceof Error ? error.message : t("导入失败", "Import failed"));
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleImport = () => {
    // Android 上系统文件选择器返回的是 content:// 地址，Rust 端无法直接按路径读取；
    // 统一使用 WebView 文件选择，由前端读取文本再交给后端解析。
    if (importing) return;
    fileRef.current?.click();
  };

  return (
    <div className="screen-inner tracks-screen">
      <header className="page-header">
        <div>
          <p className="eyebrow">{t("你的轨迹收藏夹", "YOUR COLLECTION")}</p>
          <h1 className="page-title">
            {t("走过的路，", "Every road you walked,")}
            <br />
            {t("都在这儿。", "all lives here.")}
          </h1>
        </div>
        <button
          type="button"
          className="import-btn"
          onClick={() => void handleImport()}
          disabled={importing}
        >
          <IconImport size={18} />
          <span>{importing ? t("导入中", "Importing") : "GPX"}</span>
        </button>
      </header>

      <input
        ref={fileRef}
        type="file"
        className="hidden-input"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void importFromFile(file);
        }}
      />

      <div className="search-bar">
        <IconSearch size={18} />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("搜索轨迹名称或备注", "Search track name or note")}
          aria-label={t("搜索轨迹", "Search tracks")}
        />
        {query && (
          <button type="button" className="search-clear" onClick={() => setQuery("")}>
            {t("清除", "Clear")}
          </button>
        )}
      </div>

      <div className="filter-row">
        {filters.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`filter-chip ${filter === item.key ? "active" : ""}`}
            onClick={() => setFilter(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="collection-meta">
        <span>{t(`${tracks.length} 段轨迹`, `${tracks.length} tracks`)}</span>
        <span className="dot-sep">·</span>
        <span>{t("合计", "Total")} {formatDistance(totalDistance, 1)}</span>
      </div>

      {loading && tracks.length === 0 ? (
        <div className="skeleton-list">
          {[0, 1, 2].map((item) => (
            <div className="skeleton-card" key={item} />
          ))}
        </div>
      ) : tracks.length === 0 ? (
        <div className="empty-state">
          <svg viewBox="0 0 120 90" className="empty-art" aria-hidden="true">
            <path
              d="M12 70c16-26 30 8 44-16s24 4 36-14"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeDasharray="1 7"
            />
            <circle cx="12" cy="70" r="4" fill="currentColor" />
            <circle cx="92" cy="40" r="4" fill="currentColor" />
          </svg>
          <h3>{query || filter !== "all" ? t("没有找到这段路", "No matching tracks") : t("收藏夹还是空的", "Your collection is empty")}</h3>
          <p>
            {query || filter !== "all"
              ? t("换个关键词或出行方式试试。", "Try another keyword or activity.")
              : t("在记录页出发，或导入一份 GPX 轨迹。", "Start recording, or import a GPX track.")}
          </p>
        </div>
      ) : (
        groups.map((group) => (
          <section className="month-group" key={group.label}>
            <div className="month-head">
              <span>{group.label}</span>
              <span className="month-count">{t(`${group.items.length} 段`, `${group.items.length} tracks`)}</span>
            </div>
            {group.items.map((track) => (
              <button
                type="button"
                className="track-card"
                key={track.id}
                onClick={() => onOpen(track.id)}
              >
                <div className="track-thumb-wrap">
                  <RouteThumb
                    points={previewPoints(track)}
                    stroke={ACTIVITY_COLOR[track.activity]}
                  />
                  <span
                    className="track-activity-badge"
                    style={{ color: ACTIVITY_COLOR[track.activity] }}
                  >
                    <ActivityIcon activity={track.activity} size={15} />
                  </span>
                </div>
                <div className="track-info">
                  <div className="track-title-row">
                    <h3>{track.name}</h3>
                    {track.eggId && (
                      <span className="egg-mark" aria-label={t("获得彩蛋路牌", "Easter egg sign earned")}>
                        <IconSpark size={15} />
                      </span>
                    )}
                  </div>
                  <p className="track-meta">
                    {formatDay(track.startedAt)} · {activityLabel(track.activity)}
                  </p>
                  <div className="track-stats">
                    <span className="track-distance">{formatDistance(track.distanceM)}</span>
                    <span>{formatDuration(track.durationS)}</span>
                    <span>{formatSpeed(track.avgSpeed)} km/h</span>
                  </div>
                </div>
                <span className="track-chevron" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none">
                    <path
                      d="M9 5l7 7-7 7"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
              </button>
            ))}
          </section>
        ))
      )}

      <p className="list-footnote">
        {filter === "all" ? t("每一段路，都是自己走出来的。", "Every road is one you walked yourself.") : t(`${activityLabel(filter)}记录`, `${activityLabel(filter)} recordings`)}
      </p>
    </div>
  );
}
