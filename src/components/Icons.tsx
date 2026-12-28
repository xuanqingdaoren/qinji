import type { Activity } from "../types";

interface IconProps {
  size?: number;
  className?: string;
}

function base(size: number | undefined, className: string | undefined) {
  return {
    width: size ?? 22,
    height: size ?? 22,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className,
  };
}

export function IconWalk({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <circle cx="13" cy="4.6" r="2.1" />
      <path d="M11 9.3l2.2 2.9-1.8 3.1-1.4 4.3" />
      <path d="M13.2 12.2l3.2 1.9 1.3 3.7" />
      <path d="M9.8 12.4L7 14.2l-.7 3.8" />
    </svg>
  );
}

export function IconBike({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <circle cx="5.6" cy="17" r="3.2" />
      <circle cx="18.4" cy="17" r="3.2" />
      <path d="M8.6 17l3.2-6.2h3.4L18.4 17" />
      <path d="M11.8 10.8L10 6.8h-1.8" />
      <path d="M9.4 6.8h3.6" />
      <path d="M15.2 10.8l1.6-4" />
    </svg>
  );
}

export function IconMoto({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <circle cx="5.4" cy="16.8" r="3.1" />
      <circle cx="18.6" cy="16.8" r="3.1" />
      <path d="M8.5 16.8h5.2l2.2-5.4h2.7" />
      <path d="M13.7 11.4L11 8.2H8.6" />
      <path d="M15.9 8.2h3" />
    </svg>
  );
}

export function IconCar({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M4 15.4l1.4-4.2A2 2 0 017.3 9.8h9.4a2 2 0 011.9 1.4L20 15.4" />
      <path d="M3.4 15.4h17.2v2.5H3.4z" />
      <circle cx="7" cy="18.6" r="1.5" />
      <circle cx="17" cy="18.6" r="1.5" />
      <path d="M7 12.6h10" />
    </svg>
  );
}

export function IconRecord({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <circle cx="12" cy="12" r="8.4" />
      <circle cx="12" cy="12" r="3.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconRoute({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <circle cx="5.5" cy="18.5" r="2.2" />
      <circle cx="18.5" cy="5.5" r="2.2" />
      <path d="M7.6 17.4c3.4-1.6 1.2-5.2 3.3-7.2 1.3-1.2 3.3-.4 4.4-1.6" />
      <path d="M9.5 6.6h4.2v4.2" />
    </svg>
  );
}

export function IconChart({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M5 19V9.5" />
      <path d="M10 19V5" />
      <path d="M15 19v-6.5" />
      <path d="M20 19V8" />
      <path d="M3.5 19h17" />
    </svg>
  );
}

export function IconPlay({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M8 5.5l10 6.5-10 6.5z" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconPause({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <rect x="7" y="5.4" width="3.4" height="13.2" rx="1" fill="currentColor" stroke="none" />
      <rect x="13.6" y="5.4" width="3.4" height="13.2" rx="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconStop({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <rect x="6.5" y="6.5" width="11" height="11" rx="2.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconShare({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M12 3.5v10.8" />
      <path d="M8.4 7.1L12 3.5l3.6 3.6" />
      <path d="M5.5 12.8v5.1a2.6 2.6 0 002.6 2.6h7.8a2.6 2.6 0 002.6-2.6v-5.1" />
    </svg>
  );
}

export function IconDownload({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M12 4v10" />
      <path d="M8.2 10.4L12 14.2l3.8-3.8" />
      <path d="M5 17.5v1.2A1.8 1.8 0 006.8 20.5h10.4a1.8 1.8 0 001.8-1.8v-1.2" />
    </svg>
  );
}

export function IconBack({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M14.5 5.5L8 12l6.5 6.5" />
    </svg>
  );
}

export function IconTrash({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M4.5 7h15" />
      <path d="M9.5 7V5.2h5V7" />
      <path d="M6.6 7l.8 12a1.8 1.8 0 001.8 1.7h5.6a1.8 1.8 0 001.8-1.7l.8-12" />
      <path d="M10.2 10.5v6.6M13.8 10.5v6.6" />
    </svg>
  );
}

export function IconPlus({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function IconSearch({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <circle cx="10.8" cy="10.8" r="6.2" />
      <path d="M15.4 15.4L20 20" />
    </svg>
  );
}

export function IconEdit({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M4.5 19.5l.7-4 10-10a2.2 2.2 0 013.1 3.1l-10 10z" />
      <path d="M13.4 7.2l3.4 3.4" />
    </svg>
  );
}

export function IconClose({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function IconSpark({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M12 3.6l1.9 5.2 5.2 1.9-5.2 1.9L12 17.8l-1.9-5.2-5.2-1.9 5.2-1.9z" />
      <path d="M18.4 15.6l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" />
    </svg>
  );
}

export function IconImport({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M12 4v9.5" />
      <path d="M8.4 9.9L12 13.5l3.6-3.6" />
      <path d="M4.5 15.5v2a2 2 0 002 2h11a2 2 0 002-2v-2" />
    </svg>
  );
}

export function IconPin({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M12 21s6.2-5.6 6.2-10.2A6.2 6.2 0 005.8 10.8C5.8 15.4 12 21 12 21z" />
      <circle cx="12" cy="10.6" r="2.2" />
    </svg>
  );
}

export function IconCheck({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M4.8 12.6l4.5 4.4L19.2 7" />
    </svg>
  );
}

export function IconLayers({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M12 4.2l8 4-8 4-8-4z" />
      <path d="M4.6 12.3l7.4 3.7 7.4-3.7" />
      <path d="M4.6 16.4l7.4 3.7 7.4-3.7" />
    </svg>
  );
}

export function IconSettings({ size, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <circle cx="12" cy="12" r="3.1" />
      <path d="M19.2 13.6a7.8 7.8 0 000-3.2l1.6-1.2-1.6-2.8-1.9.8a7.6 7.6 0 00-2.8-1.6L14.2 3h-3.2l-.3 2.6a7.6 7.6 0 00-2.8 1.6l-1.9-.8-1.6 2.8 1.6 1.2a7.8 7.8 0 000 3.2l-1.6 1.2 1.6 2.8 1.9-.8a7.6 7.6 0 002.8 1.6l.3 2.6h3.2l.3-2.6a7.6 7.6 0 002.8-1.6l1.9.8 1.6-2.8z" />
    </svg>
  );
}

export function ActivityIcon({ activity, size = 20 }: { activity: Activity; size?: number }) {
  switch (activity) {
    case "bike":
      return <IconBike size={size} />;
    case "moto":
      return <IconMoto size={size} />;
    case "drive":
      return <IconCar size={size} />;
    default:
      return <IconWalk size={size} />;
  }
}
