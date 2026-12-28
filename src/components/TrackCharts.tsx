import { useId, useMemo } from "react";
import { formatDuration, formatPace } from "../lib/format";
import { haversine } from "../lib/route";
import type { TrackPoint } from "../types";

interface Sample {
  x: number;
  y: number;
}

interface ChartData {
  samples: Sample[];
  min: number;
  max: number;
  durationS: number;
}

function downsample(samples: Sample[], limit = 180): Sample[] {
  if (samples.length <= limit) return samples;
  const step = (samples.length - 1) / (limit - 1);
  return Array.from({ length: limit }, (_, index) => samples[Math.round(index * step)]);
}

function elevationData(points: TrackPoint[]): ChartData | null {
  const valid = points.filter(
    (point) => typeof point.ele === "number" && Number.isFinite(point.ele),
  );
  if (valid.length < 2) return null;
  const start = valid[0].ts;
  const samples = downsample(
    valid.map((point) => ({
      x: Math.max(0, (point.ts - start) / 1000),
      y: point.ele as number,
    })),
  );
  let min = Infinity;
  let max = -Infinity;
  for (const sample of samples) {
    min = Math.min(min, sample.y);
    max = Math.max(max, sample.y);
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  if (max - min < 2) {
    min -= 1;
    max += 1;
  }
  return { samples, min, max, durationS: samples[samples.length - 1].x };
}

function paceData(points: TrackPoint[]): ChartData | null {
  if (points.length < 3) return null;
  const start = points[0].ts;
  const raw: Sample[] = [];
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1];
    const b = points[index];
    const seconds = (b.ts - a.ts) / 1000;
    if (seconds <= 0 || seconds > 120) continue;
    const distance = haversine(a, b);
    if (distance < 0.4) continue;
    const reported =
      typeof b.speed === "number" && b.speed > 0.3 && b.speed < 40 ? b.speed : null;
    const speed = reported ?? distance / seconds;
    if (!Number.isFinite(speed) || speed <= 0.3 || speed > 40) continue;
    const pace = 1000 / speed;
    if (pace < 120 || pace > 2400) continue;
    raw.push({ x: Math.max(0, (b.ts - start) / 1000), y: pace });
  }
  if (raw.length < 2) return null;

  // 用前后各两点做滑动平均，压住 GPS 配速抖动。
  const smoothed = raw.map((sample, index) => {
    let sum = 0;
    let count = 0;
    for (let offset = -2; offset <= 2; offset += 1) {
      const neighbor = raw[index + offset];
      if (neighbor) {
        sum += neighbor.y;
        count += 1;
      }
    }
    return { x: sample.x, y: sum / count };
  });

  const samples = downsample(smoothed);
  let min = Infinity;
  let max = -Infinity;
  for (const sample of samples) {
    min = Math.min(min, sample.y);
    max = Math.max(max, sample.y);
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  if (max - min < 8) {
    min -= 4;
    max += 4;
  }
  return { samples, min, max, durationS: samples[samples.length - 1].x };
}

function paceText(secondsPerKm: number): string {
  return `${formatPace(1000, secondsPerKm)}/km`;
}

interface ChartCardProps {
  eyebrow: string;
  title: string;
  data: ChartData | null;
  mode: "elevation" | "pace";
  color: string;
  emptyText: string;
}

function ChartCard({ eyebrow, title, data, mode, color, emptyText }: ChartCardProps) {
  const gradientId = `chart-${useId().replace(/:/g, "")}`;

  if (!data) {
    return (
      <div className="chart-card">
        <div className="chart-head">
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h3>{title}</h3>
          </div>
        </div>
        <p className="chart-empty">{emptyText}</p>
      </div>
    );
  }

  const width = 320;
  const height = 110;
  const left = 6;
  const right = 6;
  const top = 8;
  const bottom = 8;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const maxX = Math.max(1, data.samples[data.samples.length - 1].x);

  const xOf = (value: number) => left + (value / maxX) * plotWidth;
  const yOf = (value: number) => {
    const norm = data.max === data.min ? 0.5 : (value - data.min) / (data.max - data.min);
    // 海拔：越高越靠上；配速：数值越小（越快）越靠上。
    const ratio = mode === "pace" ? norm : 1 - norm;
    return top + ratio * plotHeight;
  };

  const line = data.samples
    .map(
      (sample, index) =>
        `${index === 0 ? "M" : "L"}${xOf(sample.x).toFixed(1)},${yOf(sample.y).toFixed(1)}`,
    )
    .join(" ");
  const area = `${line} L${(left + plotWidth).toFixed(1)},${(top + plotHeight).toFixed(
    1,
  )} L${left},${(top + plotHeight).toFixed(1)} Z`;

  return (
    <div className="chart-card">
      <div className="chart-head">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h3>{title}</h3>
        </div>
        <div className="chart-range">
          <div>
            <strong>
              {mode === "pace" ? paceText(data.min) : `${Math.round(data.max)} m`}
            </strong>
            <span>{mode === "pace" ? "最快" : "最高"}</span>
          </div>
          <div>
            <strong>
              {mode === "pace" ? paceText(data.max) : `${Math.round(data.min)} m`}
            </strong>
            <span>{mode === "pace" ? "最慢" : "最低"}</span>
          </div>
        </div>
      </div>

      <svg
        className="chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={title}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((ratio) => (
          <line
            key={ratio}
            className="chart-grid"
            x1={left}
            x2={left + plotWidth}
            y1={top + ratio * plotHeight}
            y2={top + ratio * plotHeight}
          />
        ))}
        <path d={area} fill={`url(#${gradientId})`} />
        <path d={line} className="chart-line" stroke={color} />
      </svg>

      <div className="chart-foot">
        <span>开始</span>
        <span>{formatDuration(data.durationS)}</span>
      </div>
    </div>
  );
}

export default function TrackCharts({ points }: { points: TrackPoint[] }) {
  const elevation = useMemo(() => elevationData(points), [points]);
  const pace = useMemo(() => paceData(points), [points]);

  return (
    <section className="track-charts">
      <ChartCard
        eyebrow="海拔 / m"
        title="一路的起伏"
        data={elevation}
        mode="elevation"
        color="#2E6B4F"
        emptyText="这段记录没有可用的海拔数据。"
      />
      <ChartCard
        eyebrow="配速 / min·km⁻¹"
        title="速度的变化"
        data={pace}
        mode="pace"
        color="#C46A3F"
        emptyText="配速数据不足，再走一段就能看到曲线。"
      />
    </section>
  );
}
