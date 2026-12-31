import { Canvas, Path2D, token } from "nsh";

/**
 * Lucide 24x24 SVG path definitions for GUI icons.
 * Never use Unicode glyphs (▾, ›, ✕, ✓) or emoji as GUI icons.
 */
const ICON_PATHS = {
  "alert-circle": ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z", "M12 8v4", "M12 16h.01"],
  "arrow-down": ["M12 5v14", "m19 12-7 7-7-7"],
  "arrow-up": ["m5 12 7-7 7 7", "M12 19V5"],
  "arrow-up-down": ["m21 16-4 4-4-4", "M17 20V4", "m3 8 4-4 4 4", "M7 4v16"],
  "book-open": [
    "M12 7v14",
    "M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z",
  ],
  "bookmark": ["M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"],
  "library": ["M4 4v16", "M8 4v16", "M12 4v16", "m16 4 4 16"],
  "panels": ["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z", "M12 3v18", "M12 12h9"],
  "layers": ["m12 3 10 5-10 5L2 8Z", "m2 12 10 5 10-5", "m2 16 10 5 10-5"],
  "lock": [
    "M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z",
    "M7 11V7a5 5 0 0 1 10 0v4",
  ],
  "check": ["M20 6 9 17l-5-5"],
  "chevron-down": ["m6 9 6 6 6-6"],
  "chevron-left": ["m15 18-6-6 6-6"],
  "chevron-right": ["m9 18 6-6-6-6"],
  "clock": ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z", "M12 6v6l4 2"],
  "compass": [
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z",
    "m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z",
  ],
  "download": ["M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "m7 10 5 5 5-5", "M12 15V3"],
  "globe": [
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z",
    "M2 12h20",
    "M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20Z",
  ],
  "grip-vertical": [
    "M9 5m-1 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
    "M9 12m-1 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
    "M9 19m-1 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
    "M15 5m-1 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
    "M15 12m-1 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
    "M15 19m-1 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
  ],
  "ellipsis": [
    "M12 12m-1 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
    "M19 12m-1 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
    "M5 12m-1 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
  ],
  "image": [
    "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z",
    "M9 9m-2 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
    "m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21",
  ],
  "info": ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z", "M12 16v-4", "M12 8h.01"],
  "infinity": [
    "M12 12c-2-2.67-4-4-6-4a4 4 0 1 0 0 8c2 0 4-1.33 6-4Z",
    "M12 12c2 2.67 4 4 6 4a4 4 0 0 0 0-8c-2 0-4 1.33-6 4Z",
  ],
  "minus": ["M5 12h14"],
  "moon": ["M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"],
  "plus": ["M5 12h14", "M12 5v14"],
  "refresh-cw": [
    "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8",
    "M21 3v5h-5",
    "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16",
    "M8 16H3v5",
  ],
  "rotate-ccw": [
    "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8",
    "M3 3v5h5",
  ],
  "search": ["M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z", "m21 21-4.3-4.3"],
  "settings": [
    "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
    "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z",
  ],
  "shield-check": [
    "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
    "m9 12 2 2 4-4",
  ],
  "shuffle": [
    "m18 14 4 4-4 4",
    "m18 2 4 4-4 4",
    "M2 18h1.973a4 4 0 0 0 3.3-1.7l5.454-8.6a4 4 0 0 1 3.3-1.7H22",
    "M2 6h1.972a4 4 0 0 1 3.6 2.2",
    "M22 18h-6.041a4 4 0 0 1-3.3-1.8l-.359-.45",
  ],
  "sun": [
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z",
    "M12 2v2",
    "M12 20v2",
    "m4.93 4.93 1.41 1.41",
    "m17.66 17.66 1.41 1.41",
    "M2 12h2",
    "M20 12h2",
    "m6.34 17.66-1.41 1.41",
    "m19.07 4.93-1.41 1.41",
  ],
  "trash": [
    "M3 6h18",
    "M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6",
    "M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2",
  ],
  "wifi-off": [
    "M12 20h.01",
    "M8.5 16.429a5 5 0 0 1 7 0",
    "M5 12.859a10 10 0 0 1 5.17-2.69",
    "M19 12.859a10 10 0 0 0-2.007-1.523",
    "M2 8.82a15 15 0 0 1 4.177-2.643",
    "M22 8.82a15 15 0 0 0-11.288-3.764",
    "m2 2 20 20",
  ],
  "x": ["M18 6 6 18", "m6 6 12 12"],
} as const;

export type IconName = keyof typeof ICON_PATHS;
export type IconSize = "xs" | "sm" | "md" | "lg";
export type IconTone =
  | "foreground"
  | "muted"
  | "primary"
  | "primary-foreground"
  | "secondary-foreground"
  | "accent-foreground"
  | "destructive"
  | "destructive-foreground"
  | "success"
  | "warning";

const SIZE_PX: Record<IconSize, number> = {
  xs: 14,
  sm: 16,
  md: 20,
  lg: 24,
};

function resolveToneColor(tone: IconTone): string {
  switch (tone) {
    case "muted":
      return token("muted-foreground");
    case "primary":
      return token("primary");
    case "primary-foreground":
      return token("primary-foreground");
    case "secondary-foreground":
      return token("secondary-foreground");
    case "accent-foreground":
      return token("accent-foreground");
    case "destructive":
      return token("destructive");
    case "destructive-foreground":
      return token("destructive-foreground");
    case "success":
      return token("success");
    case "warning":
      return token("warning");
    default:
      return token("foreground");
  }
}

export interface IconProps {
  name: IconName;
  size?: IconSize;
  tone?: IconTone;
  strokeWidth?: number;
  class?: string;
}

export function Icon(props: IconProps) {
  const px = () => SIZE_PX[props.size ?? "sm"];
  const paths = () => ICON_PATHS[props.name].map((d) => new Path2D(d));

  return (
    <Canvas
      class={props.class}
      style={{ width: px(), height: px(), flexShrink: 0 }}
      accessibilityElementsHidden
      draw={(ctx, { width, height }) => {
        ctx.save();
        ctx.scale(width / 24, height / 24);
        ctx.strokeStyle = resolveToneColor(props.tone ?? "foreground");
        ctx.lineWidth = props.strokeWidth ?? 2;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (const path of paths()) {
          ctx.stroke(path);
        }
        ctx.restore();
      }}
    />
  );
}
