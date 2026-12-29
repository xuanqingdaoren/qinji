import { useEffect, useMemo, useRef, useState } from "react";
import MapView from "../components/MapView";
import { ActivityIcon } from "../components/Icons";
import { samplingIntervalMs, useRecorder } from "../hooks/useRecorder";
import {
  activityLabel,
  formatDistanceParts,
  formatDuration,
  formatSpeed,
  formatDay,
  greeting,
} from "../lib/format";
import { usePrefs, useT } from "../lib/prefs";
import { confirmDialog } from "../lib/confirm";
import type { Activity, TrackSummary } from "../types";

interface RecordScreenProps {
  onFinished: (track: TrackSummary) => void;
  onToast: (message: string) => void;
}

const ACTIVITIES: Activity[] = ["walk", "bike", "moto", "drive"];
const HOLD_DURATION_MS = 2000;
const HOLD_CIRCUMFERENCE = 2 * Math.PI * 37;

export default function RecordScreen({ onFinished, onToast }: RecordScreenProps) {
  const recorder = useRecorder();
  const prefs = usePrefs();
  const t = useT();
  const [activity, setActivity] = useState<Activity>("walk");
  const [centerSignal, setCenterSignal] = useState(0);
  const [holdProgress, setHoldProgress] = useState(0);
  const holdRafRef = useRef<number | null>(null);
  const holdStartRef = useRef(0);
  const holdActiveRef = useRef(false);

  const {
    status,
    points,
    snapshot,
    elapsedS,
    error,
    gps,
    demo,
    activeTrack,
    start,
    startDemo,
    pause,
    resume,
    finish,
    discard,
    resumeActive,
    discardActive,
    clearError,
  } = recorder;

  const active = status === "recording" || status === "paused" || status === "finishing";
  const distance = snapshot?.distanceM ?? 0;
  const speed = snapshot?.avgSpeed ?? 0;
  const distanceParts = useMemo(() => formatDistanceParts(distance), [distance]);
  const lastPoint = points[points.length - 1];

  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const wakeLock = (navigator as Navigator & {
      wakeLock?: { request: (type: string) => Promise<{ release: () => Promise<void> }> };
    }).wakeLock;
    if (status === "recording" && wakeLock) {
      wakeLock
        .request("screen")
        .then((value) => {
          lock = value;
        })
        .catch(() => undefined);
    }
    return () => {
      if (lock) void lock.release().catch(() => undefined);
    };
  }, [status]);

  const handleStart = async () => {
    setCenterSignal((value) => value + 1);
    await start(activity);
  };

  const handleResumeActive = async () => {
    setCenterSignal((value) => value + 1);
    await resumeActive();
  };

  const handleFinish = async () => {
    const summary = await finish();
    if (summary) {
      onToast(t("这段路已收进收藏夹", "Saved to your tracks"));
      onFinished(summary);
    }
  };

  const handleDiscard = async () => {
    if (!(await confirmDialog(t("放弃这段记录？已采集的轨迹会被删除。", "Discard this recording? Collected points will be deleted.")))) return;
    await discard();
    onToast(t("已放弃这段记录", "Recording discarded"));
  };

  const cancelHold = () => {
    holdActiveRef.current = false;
    if (holdRafRef.current !== null) {
      cancelAnimationFrame(holdRafRef.current);
      holdRafRef.current = null;
    }
    setHoldProgress(0);
  };

  const beginHold = () => {
    if (status === "finishing" || holdActiveRef.current) return;
    holdActiveRef.current = true;
    holdStartRef.current = performance.now();
    const tick = (now: number) => {
      if (!holdActiveRef.current) return;
      const next = Math.min(1, (now - holdStartRef.current) / HOLD_DURATION_MS);
      setHoldProgress(next);
      if (next >= 1) {
        holdActiveRef.current = false;
        holdRafRef.current = null;
        setHoldProgress(0);
        void handleFinish();
        return;
      }
      holdRafRef.current = requestAnimationFrame(tick);
    };
    holdRafRef.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    return () => {
      if (holdRafRef.current !== null) cancelAnimationFrame(holdRafRef.current);
    };
  }, []);

  const gpsLabel =
    gps === "good"
      ? t("GPS 良好", "GPS good")
      : gps === "weak"
        ? t("信号一般", "Signal fair")
        : gps === "off"
          ? t("信号较弱", "Signal weak")
          : t("定位中", "Locating");
  const locale = prefs.language === "en" ? "en-US" : "zh-CN";

  return (
    <div className="screen-inner record-screen">
      <header className="brand-row">
        <div className="brand">
          <span className="brand-mark">
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <path
                d="M5 24c4-9 8 3 12-6s6-5 10-8"
                fill="none"
                stroke="currentColor"
                strokeWidth="3.4"
                strokeLinecap="round"
              />
              <circle cx="5" cy="24" r="2.6" fill="currentColor" />
            </svg>
          </span>
          <span className="brand-name">秦迹</span>
          <span className="brand-sub">QINJI</span>
        </div>
        <span className="date-chip">{formatDay(Date.now())}</span>
      </header>

      {!active && (
        <section className="hero">
          <div className="hero-kicker-row">
            {prefs.avatar && <img className="hero-avatar" src={prefs.avatar} alt="" />}
            <p className="hero-kicker">
              {greeting()}
              {prefs.nickname.trim() ? `${prefs.language === "en" ? ", " : "，" }${prefs.nickname.trim()}` : ""}
            </p>
          </div>
          <h1 className="hero-title">
            {t("每一次出发，", "Every departure")}
            <br />
            {t("都值得收藏。", "deserves to be kept.")}
          </h1>
          <p className="hero-sub">
            {t("从家附近的街巷，到远方的山海。", "From nearby alleys to distant mountains and seas.")}
          </p>
        </section>
      )}

      {active && (
        <div className="session-heading">
          <div>
            <p className="hero-kicker">{demo ? t("演示记录中", "Demo recording") : t("正在记录", "Recording")}</p>
            <h1 className="session-title">
              {activityLabel(activity)} · {t("这一程", "this trip")}
            </h1>
          </div>
          <span className={`live-pill ${status === "paused" ? "paused" : ""}`}>
            <span className="live-dot" />
            {status === "finishing" ? t("正在保存", "Saving") : status === "paused" ? t("已暂停", "Paused") : t("记录中", "Live")}
          </span>
        </div>
      )}

      {activeTrack && !active && (
        <div className="notice-card">
          <div>
            <strong>{t("有一段未结束的记录", "An unfinished recording")}</strong>
            <span>
              {activeTrack.name} · {t("上次停在了", "paused at")} {formatDistanceParts(activeTrack.distanceM).value}
              {formatDistanceParts(activeTrack.distanceM).unit}
            </span>
          </div>
          <div className="notice-actions">
            <button type="button" className="ghost-btn" onClick={() => void discardActive()}>
              {t("放弃", "Discard")}
            </button>
            <button type="button" className="solid-btn" onClick={() => void handleResumeActive()}>
              {t("继续", "Resume")}
            </button>
          </div>
        </div>
      )}

      <div className={`map-card ${active ? "map-card-live" : ""}`}>
        <MapView
          points={points}
          mode="live"
          emptyText={active ? t("正在等待第一个定位点…", "Waiting for the first GPS fix…") : t("出发后，路线会画在这里", "Your route will appear here once you start")}
          stroke="#2E6B4F"
          activity={activity}
          routeGeometry={recorder.routeGeometry}
          autoOffline={active}
          centerSignal={centerSignal}
        />

        <div className="map-overlay-top">
          <span className={`gps-chip ${gps}`}>
            <span className="gps-dot" />
            {gpsLabel}
          </span>
          {demo && <span className="demo-chip">{t("演示轨迹", "Demo track")}</span>}
        </div>

        {active && (
          <div className="live-stats">
            <div className="live-stat-main">
              <span className="live-value">{distanceParts.value}</span>
              <span className="live-unit">{distanceParts.unit}</span>
            </div>
            <div className="live-stat">
              <span className="live-label">{t("时长", "Time")}</span>
              <span className="live-stat-value">{formatDuration(elapsedS)}</span>
            </div>
            <div className="live-stat">
              <span className="live-label">{t("均速", "Avg")}</span>
              <span className="live-stat-value">
                {formatSpeed(speed)}
                <small> km/h</small>
              </span>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="error-banner">
          <p>{error}</p>
          <div className="error-actions">
            {status === "paused" && (
              <button type="button" className="solid-btn" onClick={() => void startDemo(activity)}>
                {t("演示记录", "Demo")}
              </button>
            )}
            <button type="button" className="ghost-btn" onClick={clearError}>
              {t("知道了", "Got it")}
            </button>
          </div>
        </div>
      )}

      {!active && (
        <div className="activity-switch" role="tablist" aria-label={t("出行方式", "Activity")}>
          {ACTIVITIES.map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={activity === item}
              className={`activity-chip ${activity === item ? "active" : ""}`}
              onClick={() => setActivity(item)}
            >
              <ActivityIcon activity={item} size={19} />
              <span>{activityLabel(item)}</span>
            </button>
          ))}
        </div>
      )}

      <div className="record-dock">
        {!active && (
          <div className="record-idle">
            <button
              type="button"
              className="record-fab"
              disabled={status === "starting"}
              onClick={() => void handleStart()}
              aria-label={t(`开始${activityLabel(activity)}记录`, `Start ${activityLabel(activity)} recording`)}
            >
              <span className="record-fab-ring" />
              <span className="record-fab-core" />
            </button>
            <p className="record-hint">
              {status === "starting"
                ? t("正在获取定位…", "Getting location…")
                : t(
                    `点一下，开始记录${activityLabel(activity)} · 每 ${Math.round(samplingIntervalMs(activity) / 1000)} 秒定位`,
                    `Tap to start ${activityLabel(activity)} · GPS every ${Math.round(samplingIntervalMs(activity) / 1000)}s`,
                  )}
            </p>
          </div>
        )}

        {active && (
          <div className="record-controls">
            <button
              type="button"
              className="control-round"
              onClick={() => (status === "paused" ? void resume() : void pause())}
              disabled={status === "finishing"}
            >
              {status === "paused" ? (
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                  <path d="M8 5.5l10 6.5-10 6.5z" fill="currentColor" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                  <rect x="7" y="5.5" width="3.4" height="13" rx="1" fill="currentColor" />
                  <rect x="13.6" y="5.5" width="3.4" height="13" rx="1" fill="currentColor" />
                </svg>
              )}
              <span>{status === "paused" ? t("继续", "Resume") : t("暂停", "Pause")}</span>
            </button>

            <button
              type="button"
              className={`record-fab stop ${holdProgress > 0 ? "holding" : ""}`}
              disabled={status === "finishing"}
              onPointerDown={(event) => {
                event.preventDefault();
                try {
                  event.currentTarget.setPointerCapture(event.pointerId);
                } catch {
                  // 部分环境不支持指针捕获
                }
                beginHold();
              }}
              onPointerUp={cancelHold}
              onPointerCancel={cancelHold}
              onLostPointerCapture={() => {
                if (holdActiveRef.current) cancelHold();
              }}
              onKeyDown={(event) => {
                if (event.key === " " || event.key === "Enter") {
                  event.preventDefault();
                  beginHold();
                }
              }}
              onKeyUp={(event) => {
                if (event.key === " " || event.key === "Enter") cancelHold();
              }}
              onContextMenu={(event) => event.preventDefault()}
              aria-label={t("长按 2 秒结束记录", "Hold 2s to finish recording")}
            >
              <svg className="hold-progress" viewBox="0 0 80 80" aria-hidden="true">
                <circle className="hold-track" cx="40" cy="40" r="37" />
                <circle
                  className="hold-fill"
                  cx="40"
                  cy="40"
                  r="37"
                  strokeDasharray={HOLD_CIRCUMFERENCE}
                  strokeDashoffset={HOLD_CIRCUMFERENCE * (1 - holdProgress)}
                />
              </svg>
              <span className="record-fab-ring" />
              <span className="record-fab-core" />
            </button>

            <button type="button" className="control-round" onClick={() => void handleDiscard()}>
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <path
                  d="M5 7h14M9.5 7V5.2h5V7M6.8 7l.7 12a1.8 1.8 0 001.8 1.7h5.4a1.8 1.8 0 001.8-1.7l.7-12"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
              <span>{t("放弃", "Discard")}</span>
            </button>
          </div>
        )}

        {active && (
          <p className="record-hold-hint">
            {t("长按中间按钮 2 秒结束记录", "Hold the center button for 2s to finish")}
          </p>
        )}

        <p className="record-footnote">
          {lastPoint
            ? t(
                `最近一次定位 ${new Date(lastPoint.ts).toLocaleTimeString(locale, {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                  hourCycle: "h23",
                })}`,
                `Last fix ${new Date(lastPoint.ts).toLocaleTimeString(locale, {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                  hourCycle: "h23",
                })}`,
              )
            : t("轨迹与照片只保存在本机", "Tracks and photos stay only on this device")}
        </p>
      </div>
    </div>
  );
}
