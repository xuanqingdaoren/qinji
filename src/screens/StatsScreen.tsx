import { useEffect, useMemo, useState } from "react";
import { ActivityIcon, IconSpark } from "../components/Icons";
import { api } from "../lib/api";
import {
  ACTIVITY_COLOR,
  activityLabel,
  formatDistance,
  formatDurationLong,
} from "../lib/format";
import { useT } from "../lib/prefs";
import type { EggSign, GlobalStats, TrackSummary } from "../types";

interface StatsScreenProps {
  refreshKey: number;
  onOpen: (id: string) => void;
  onToast: (message: string) => void;
}

const TONE_CLASS: Record<string, string> = {
  forest: "tone-forest",
  clay: "tone-clay",
  amber: "tone-amber",
  indigo: "tone-indigo",
};

export default function StatsScreen({ refreshKey, onOpen, onToast }: StatsScreenProps) {
  const t = useT();
  const [stats, setStats] = useState<GlobalStats | null>(null);
  const [tracks, setTracks] = useState<TrackSummary[]>([]);
  const [eggs, setEggs] = useState<EggSign[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([api.getStats(), api.listTracks(), api.getEggs()])
      .then(([nextStats, nextTracks, nextEggs]) => {
        if (cancelled) return;
        setStats(nextStats);
        setTracks(nextTracks);
        setEggs(nextEggs);
      })
      .catch((error: unknown) => {
        if (!cancelled) onToast(error instanceof Error ? error.message : t("读取统计失败", "Failed to load stats"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey, onToast]);

  const collected = useMemo(() => {
    const byId = new Map<string, { egg: EggSign; trackId: string; ts: number }>();
    for (const track of tracks) {
      if (!track.eggId) continue;
      const egg = eggs.find((item) => item.id === track.eggId);
      if (!egg) continue;
      const existing = byId.get(egg.id);
      if (!existing || existing.ts < track.startedAt) {
        byId.set(egg.id, { egg, trackId: track.id, ts: track.startedAt });
      }
    }
    return Array.from(byId.values()).sort((a, b) => b.ts - a.ts);
  }, [tracks, eggs]);

  const maxActivityDistance = Math.max(
    1,
    ...(stats?.activities.map((item) => item.distanceM) ?? [0]),
  );

  const totalKm = (stats?.totalDistanceM ?? 0) / 1000;

  return (
    <div className="screen-inner stats-screen">
      <header className="page-header stats-header">
        <div>
          <p className="eyebrow">{t("记录之外", "BEYOND THE TRACKS")}</p>
          <h1 className="page-title">
            {t("路走得多了，", "Walk far enough,")}
            <br />
            {t("就有了自己的地图。", "and you draw your own map.")}
          </h1>
        </div>
      </header>

      {loading && !stats ? (
        <div className="skeleton-card tall" />
      ) : (
        <>
          <section className="stats-hero">
            <div className="stats-hero-top">
              <span>{t("总里程", "Total distance")}</span>
              <span className="stats-hero-tag">ALL TIME</span>
            </div>
            <div className="stats-hero-value">
              <span className="stats-big">{totalKm.toFixed(totalKm >= 100 ? 0 : 1)}</span>
              <span className="stats-unit">km</span>
            </div>
            <p className="stats-hero-sub">
              {t(`${stats?.trackCount ?? 0} 段轨迹 · 累计 ${formatDurationLong(stats?.totalDurationS ?? 0)}`, `${stats?.trackCount ?? 0} tracks · ${formatDurationLong(stats?.totalDurationS ?? 0)} in total`)}
            </p>
            <svg viewBox="0 0 320 90" className="stats-hero-art" aria-hidden="true">
              <path
                d="M-10 74c40-34 62 12 96-12s48 8 78-18 58 14 96-16 50-6 80-24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeDasharray="2 8"
              />
              <circle cx="72" cy="62" r="3" fill="currentColor" />
              <circle cx="246" cy="26" r="3" fill="currentColor" />
            </svg>
          </section>

          <div className="stats-grid">
            <div className="stat-card">
              <span className="stat-label">{t("总时长", "Total time")}</span>
              <strong>{formatDurationLong(stats?.totalDurationS ?? 0)}</strong>
            </div>
            <div className="stat-card">
              <span className="stat-label">{t("最长一段", "Longest track")}</span>
              <strong>{formatDistance(stats?.longestDistanceM ?? 0, 1)}</strong>
            </div>
            <div className="stat-card">
              <span className="stat-label">{t("累计爬升", "Total ascent")}</span>
              <strong>{Math.round(stats?.totalElevationGain ?? 0)} m</strong>
            </div>
          </div>

          <section className="panel">
            <div className="panel-head">
              <h2>{t("出行方式", "Activities")}</h2>
              <span>{t("按里程", "By distance")}</span>
            </div>
            {stats?.activities.length ? (
              <div className="activity-bars">
                {stats.activities.map((item) => (
                  <div className="activity-bar-row" key={item.activity}>
                    <span
                      className="activity-bar-icon"
                      style={{ color: ACTIVITY_COLOR[item.activity] }}
                    >
                      <ActivityIcon activity={item.activity} size={17} />
                    </span>
                    <div className="activity-bar-body">
                      <div className="activity-bar-label">
                        <span>{activityLabel(item.activity)}</span>
                        <span>{formatDistance(item.distanceM, 1)}</span>
                      </div>
                      <div className="activity-bar-track">
                        <span
                          style={{
                            width: `${Math.max(4, (item.distanceM / maxActivityDistance) * 100)}%`,
                            background: ACTIVITY_COLOR[item.activity],
                          }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="panel-empty">{t("还没有完成的轨迹。", "No finished tracks yet.")}</p>
            )}
          </section>

          <section className="panel egg-panel">
            <div className="panel-head">
              <h2>{t("彩蛋路牌", "Egg signs")}</h2>
              <span>
                {t(`${collected.length} / ${eggs.length || 12} 块`, `${collected.length} / ${eggs.length || 12}`)}
              </span>
            </div>
            {collected.length === 0 ? (
              <p className="panel-empty">
                {t(
                  "完成一段 200 米以上的轨迹，就有机会遇见一块属于自己的路牌。",
                  "Finish a track longer than 200 m and you may meet a sign of your own.",
                )}
              </p>
            ) : (
              <div className="egg-scroll">
                {collected.map(({ egg, trackId }) => (
                  <button
                    type="button"
                    key={egg.id}
                    className={`egg-card ${TONE_CLASS[egg.tone] ?? "tone-forest"}`}
                    onClick={() => onOpen(trackId)}
                  >
                    <span className="egg-card-kicker">
                      <IconSpark size={13} /> {t("彩蛋路牌", "Egg sign")}
                    </span>
                    <strong>{egg.title}</strong>
                    <span>{egg.subtitle}</span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <p className="list-footnote">
            {t("步行、骑行、摩托、驾车，都算数。", "Walking, cycling, moto and driving all count.")}
          </p>
        </>
      )}
    </div>
  );
}
