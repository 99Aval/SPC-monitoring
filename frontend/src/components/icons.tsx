import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement>;

const base = {
  width: 16,
  height: 16,
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

/** A printed cell: green nitride square, two busbars, fine fingers. */
export function CellMark(props: P) {
  return (
    <svg viewBox="0 0 28 28" width={28} height={28} aria-hidden {...props}>
      <rect x="1" y="1" width="26" height="26" rx="5" fill="var(--series)" />
      {[6, 10, 14, 18, 22].map((y) => (
        <line key={y} x1="4" x2="24" y1={y} y2={y} stroke="var(--bg)" strokeOpacity="0.35" strokeWidth="0.8" />
      ))}
      <rect x="9" y="3.5" width="2" height="21" rx="1" fill="var(--bg)" />
      <rect x="17" y="3.5" width="2" height="21" rx="1" fill="var(--bg)" />
    </svg>
  );
}

export function Sun(props: P) {
  return (
    <svg {...base} {...props}>
      <circle cx="8" cy="8" r="3" />
      <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" />
    </svg>
  );
}

export function Moon(props: P) {
  return (
    <svg {...base} {...props}>
      <path d="M13.5 9.8A5.8 5.8 0 0 1 6.2 2.5a5.8 5.8 0 1 0 7.3 7.3Z" />
    </svg>
  );
}

export function Expand(props: P) {
  return (
    <svg {...base} {...props}>
      <path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9" />
    </svg>
  );
}

export function ImageIcon(props: P) {
  return (
    <svg {...base} {...props}>
      <rect x="2" y="2.5" width="12" height="11" rx="2" />
      <path d="m2.5 11 3.2-3.2a1 1 0 0 1 1.4 0L10 10.7M9 9.7l1.2-1.2a1 1 0 0 1 1.4 0l2 2" />
      <circle cx="10.5" cy="5.5" r="1" />
    </svg>
  );
}

export function Table(props: P) {
  return (
    <svg {...base} {...props}>
      <rect x="2" y="2.5" width="12" height="11" rx="2" />
      <path d="M2 6.5h12M2 10h12M6.5 6.5v7" />
    </svg>
  );
}

export function Present(props: P) {
  return (
    <svg {...base} {...props}>
      <rect x="1.5" y="2.5" width="13" height="8.5" rx="1.5" />
      <path d="M8 11v2.5M5.5 13.5h5M5 8l2-2 1.5 1.5L11 5" />
    </svg>
  );
}

export function Refresh(props: P) {
  return (
    <svg {...base} {...props}>
      <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2v3h-3" />
    </svg>
  );
}

export function History(props: P) {
  return (
    <svg {...base} {...props}>
      <path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 2.5v2.6h2.6M8 5v3.2l2 1.3" />
    </svg>
  );
}
export function Close(props: P) {
  return (
    <svg {...base} {...props}>
      <path d="m4 4 8 8M12 4l-8 8" />
    </svg>
  );
}

export function SeverityMark({ severity }: { severity: "high" | "medium" | "low" | "ok" | "info" }) {
  const common = { width: 14, height: 14, viewBox: "0 0 14 14", "aria-hidden": true as const };
  if (severity === "info")
    return (
      <svg {...common}>
        <rect x="2.5" y="2.5" width="9" height="9" rx="2" fill="none" stroke="var(--series-2)" strokeWidth="2" />
      </svg>
    );
  if (severity === "high")
    return (
      <svg {...common}>
        <path d="M7 1.5 13 12.5H1Z" fill="var(--ooc)" />
      </svg>
    );
  if (severity === "medium")
    return (
      <svg {...common}>
        <rect x="2.6" y="2.6" width="8.8" height="8.8" rx="1" transform="rotate(45 7 7)" fill="var(--warn)" />
      </svg>
    );
  if (severity === "low")
    return (
      <svg {...common}>
        <circle cx="7" cy="7" r="4.5" fill="none" stroke="var(--series)" strokeWidth="2" />
      </svg>
    );
  return (
    <svg {...common}>
      <path d="m2.5 7.5 3 3 6-7" fill="none" stroke="var(--ok)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
