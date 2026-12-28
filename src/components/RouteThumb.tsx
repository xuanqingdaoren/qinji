import { useEffect, useRef } from "react";
import type { TrackPoint } from "../types";
import { drawRouteOnCanvas } from "../lib/route";

interface RouteThumbProps {
  points: TrackPoint[];
  stroke?: string;
  className?: string;
}

export default function RouteThumb({
  points,
  stroke = "#2E6B4F",
  className = "",
}: RouteThumbProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const pointsRef = useRef(points);
  pointsRef.current = points;

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) return;
    const draw = () =>
      drawRouteOnCanvas(canvas, pointsRef.current, {
        background: "#EBE5D6",
        stroke,
        strokeWidth: 3.2,
        padding: 16,
        emptyText: "",
      });
    const observer = new ResizeObserver(draw);
    observer.observe(host);
    draw();
    return () => observer.disconnect();
  }, [stroke]);

  return (
    <div ref={hostRef} className={`route-thumb ${className}`}>
      <canvas ref={canvasRef} />
    </div>
  );
}
