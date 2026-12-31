import {
  Animated,
  Canvas,
  cleanup,
  createAnimatedValue,
  effect,
  Image,
  type ImageAsset,
  type JSX,
  platform,
  reduceMotion,
  Text,
  token,
  View,
} from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import { Icon, type IconName, type IconSize, type IconTone } from "./Icon";
import { MOTION, motionDuration } from "./motion";

export type SurfaceVariant = "flat" | "card" | "muted";

export interface SurfaceProps {
  variant?: SurfaceVariant;
  class?: string;
  children?: JSX.Element;
}

export function Surface(props: SurfaceProps) {
  const variant = () => props.variant ?? "card";
  const variantClass = () => {
    switch (variant()) {
      case "flat":
        return "bg-background";
      case "muted":
        return "bg-muted rounded-xl p-4";
      default:
        return "bg-card border border-border rounded-xl p-4";
    }
  };

  return <View class={`${variantClass()} ${props.class ?? ""}`}>{props.children}</View>;
}

export type BadgeTone = "neutral" | "primary" | "success" | "warning" | "destructive";

export interface BadgeProps {
  label: string;
  tone?: BadgeTone;
  icon?: IconName;
  testID?: string;
  class?: string;
}

const BADGE_BG: Record<BadgeTone, string> = {
  neutral: "bg-secondary",
  primary: "bg-accent",
  success: "bg-success/15",
  warning: "bg-warning/15",
  destructive: "bg-destructive/15",
};

const BADGE_TEXT: Record<BadgeTone, string> = {
  neutral: "text-secondary-foreground",
  primary: "text-accent-foreground",
  success: "text-success",
  warning: "text-warning",
  destructive: "text-destructive",
};

const BADGE_ICON: Record<BadgeTone, IconTone> = {
  neutral: "secondary-foreground",
  primary: "accent-foreground",
  success: "success",
  warning: "warning",
  destructive: "destructive",
};

export function Badge(props: BadgeProps) {
  const tone = () => props.tone ?? "neutral";
  return (
    <View
      testID={props.testID}
      class={`flex-row items-center gap-1.5 px-2.5 py-1 rounded-full self-start ${BADGE_BG[tone()]} ${props.class ?? ""}`}
    >
      {props.icon ? <Icon name={props.icon} size="xs" tone={BADGE_ICON[tone()]} /> : null}
      <Text class={`text-xs font-medium ${BADGE_TEXT[tone()]}`}>{props.label}</Text>
    </View>
  );
}

export interface SeparatorProps {
  orientation?: "horizontal" | "vertical";
  class?: string;
}

export function Separator(props: SeparatorProps) {
  const orientation = () => props.orientation ?? "horizontal";
  return (
    <View
      accessibilityElementsHidden
      class={
        orientation() === "vertical"
          ? `w-px self-stretch bg-border ${props.class ?? ""}`
          : `h-px w-full bg-border ${props.class ?? ""}`
      }
    />
  );
}

/** Shared page heading with optional navigation actions in reading order. */
export function PageHeading(props: { title: string; start?: JSX.Element; end?: JSX.Element }) {
  return (
    <View class="flex-row items-center gap-3 px-4 py-3">
      {props.start}
      <Text class="flex-1 text-xl font-semibold text-foreground">{props.title}</Text>
      {props.end}
    </View>
  );
}

export interface ListItemProps {
  /** Prominent entry point with a larger icon and a disclosure indicator. */
  variant?: "default" | "entry";
  title: string;
  subtitle?: string;
  leadingIcon?: IconName;
  /** Brand image shown in place of `leadingIcon`; decorative, since the item's title names it. */
  leadingImage?: ImageAsset;
  trailingText?: string;
  trailing?: JSX.Element;
  selected?: boolean;
  disabled?: boolean;
  testID?: string;
  class?: string;
  onPress?: () => void;
}

export function ListItem(props: ListItemProps) {
  const entry = props.variant === "entry";
  const rowPadding = entry
    ? "bg-card border border-border px-4 py-4"
    : platform.desktop ? "min-h-9 px-3 py-2" : "min-h-12 px-4 py-3";
  const content = (
    <View class="flex-1 flex-row items-center gap-3">
      {props.leadingImage ? (
        <View class={entry ? "size-11 rounded-xl bg-accent overflow-hidden" : "size-5 rounded-md overflow-hidden"}>
          <Image
            src={props.leadingImage}
            fadeDuration={0}
            class="w-full h-full"
            style={{ objectFit: "contain" }}
            accessibilityElementsHidden
          />
        </View>
      ) : props.leadingIcon ? (
        <View class={entry ? "size-11 rounded-xl bg-accent items-center justify-center" : "size-5 items-center justify-center"}>
          <Icon name={props.leadingIcon} size={entry ? "lg" : "sm"} tone={entry || props.selected ? "primary" : "muted"} />
        </View>
      ) : null}
      <View class="flex-1 gap-0.5">
        <Text class={entry ? "text-base font-semibold text-foreground" : "text-sm font-medium text-foreground"}>{props.title}</Text>
        {props.subtitle ? (
          <Text class={entry ? "text-sm text-muted-foreground" : "text-xs text-muted-foreground"}>{props.subtitle}</Text>
        ) : null}
      </View>
      {props.trailingText ? (
        <Text class="text-xs text-muted-foreground tabular-nums">{props.trailingText}</Text>
      ) : null}
      {props.trailing}
      {entry ? <Icon name="chevron-right" tone="muted" size="sm" /> : null}
    </View>
  );

  if (props.onPress) {
    return (
      <BaseButton
        testID={props.testID}
        accessibilityLabel={entry ? props.title : undefined}
        accessibilityHint={entry ? props.subtitle : undefined}
        selected={props.selected}
        disabled={props.disabled}
        onPress={props.onPress}
        class={[
          "flex-row items-center rounded-lg transition-colors duration-120 motion-reduce:transition-none",
          "hover:bg-accent/60 active:bg-accent selected:bg-accent disabled:opacity-50",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          rowPadding,
          props.class ?? "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {content}
      </BaseButton>
    );
  }

  return (
    <View
      testID={props.testID}
      class={`flex-row items-center rounded-lg ${rowPadding} ${props.class ?? ""}`}
    >
      {content}
    </View>
  );
}

export interface EmptyProps {
  icon?: IconName;
  title: string;
  description?: string;
  action?: JSX.Element;
  class?: string;
}

export function Empty(props: EmptyProps) {
  return (
    <View class={`items-center justify-center py-8 px-6 gap-2.5 ${props.class ?? ""}`}>
      {props.icon ? (
        <View class="size-11 rounded-full bg-muted items-center justify-center">
          <Icon name={props.icon} size="md" tone="muted" />
        </View>
      ) : null}
      <Text class="text-base font-medium text-foreground text-center">{props.title}</Text>
      {props.description ? (
        <Text class="text-sm text-muted-foreground text-center max-w-xs">{props.description}</Text>
      ) : null}
      {props.action ? <View class="pt-1">{props.action}</View> : null}
    </View>
  );
}

export interface SkeletonProps {
  class?: string;
}

export function Skeleton(props: SkeletonProps) {
  return (
    <View
      accessibilityElementsHidden
      class={`bg-muted rounded-md ${props.class ?? "h-4 w-full"}`}
    />
  );
}

export interface SpinnerProps {
  size?: IconSize;
  tone?: IconTone;
  accessibilityLabel?: string;
  class?: string;
}

const SPINNER_PX: Record<IconSize, number> = {
  xs: 14,
  sm: 16,
  md: 20,
  lg: 24,
};

function resolveSpinnerColor(tone: IconTone): string {
  switch (tone) {
    case "primary":
      return token("primary");
    case "primary-foreground":
      return token("primary-foreground");
    case "secondary-foreground":
      return token("secondary-foreground");
    case "destructive":
      return token("destructive");
    case "destructive-foreground":
      return token("destructive-foreground");
    case "muted":
      return token("muted-foreground");
    default:
      return token("foreground");
  }
}

export interface ProgressBarProps {
  /** Normalized progress in `0..1`. Ignored when `indeterminate` is true. */
  value: number;
  indeterminate?: boolean;
  tone?: BadgeTone;
  accessibilityLabel?: string;
  testID?: string;
  class?: string;
}

function resolveProgressColor(tone: BadgeTone): string {
  switch (tone) {
    case "success":
      return token("success");
    case "warning":
      return token("warning");
    case "destructive":
      return token("destructive");
    case "neutral":
      return token("muted-foreground");
    default:
      return token("primary");
  }
}

export function ProgressBar(props: ProgressBarProps) {
  const clamped = () => Math.max(0, Math.min(1, Number.isFinite(props.value) ? props.value : 0));
  const percent = () => Math.round(clamped() * 100);
  const progress = createAnimatedValue(clamped());
  const sweep = createAnimatedValue(0);

  effect(() => {
    const target = clamped();
    if (props.indeterminate) return;
    void progress.timing(target, { duration: motionDuration(MOTION.progress) });
  });

  effect(() => {
    if (!props.indeterminate || reduceMotion()) {
      sweep.set(0.35);
      return;
    }
    sweep.set(0);
    const anim = Animated.loop(
      Animated.timing(sweep, {
        toValue: 1,
        duration: MOTION.spinnerPeriod * 1.4,
        easing: "linear",
      }),
    );
    anim.start();
    cleanup(() => {
      anim.stop();
    });
  });

  return (
    <Canvas
      testID={props.testID}
      class={`w-full h-1.5 ${props.class ?? ""}`}
      role="progressbar"
      accessibilityLabel={props.accessibilityLabel}
      accessibilityValue={props.indeterminate ? undefined : { min: 0, max: 100, now: percent() }}
      draw={(ctx, { width, height }) => {
        if (width <= 0 || height <= 0) return;
        const r = height / 2;
        const y = height / 2;
        ctx.lineCap = "round";
        ctx.lineWidth = height;

        // Track
        ctx.strokeStyle = token("muted");
        ctx.beginPath();
        ctx.moveTo(r, y);
        ctx.lineTo(Math.max(r, width - r), y);
        ctx.stroke();

        // Fill
        ctx.strokeStyle = resolveProgressColor(props.tone ?? "primary");
        if (props.indeterminate) {
          const span = Math.max(height * 2, width * 0.3);
          const travel = Math.max(0, width - span);
          const startX = Animated.add(Animated.multiply(sweep, travel), r);
          const endX = Animated.add(startX, Math.max(0, span - height));
          ctx.beginPath();
          ctx.moveTo(startX, y);
          ctx.lineTo(endX, y);
          ctx.stroke();
          return;
        }

        if (clamped() <= 0.005) return;
        const endX = Animated.add(Animated.multiply(progress, Math.max(0, width - height)), r);
        ctx.beginPath();
        ctx.moveTo(r, y);
        ctx.lineTo(endX, y);
        ctx.stroke();
      }}
    />
  );
}

export function Spinner(props: SpinnerProps) {
  const px = () => SPINNER_PX[props.size ?? "sm"];
  const angle = createAnimatedValue(0);
  const endAngle = Animated.add(angle, Math.PI * 1.4);

  effect(() => {
    if (reduceMotion()) {
      angle.set(0);
      return;
    }
    const anim = Animated.loop(
      Animated.timing(angle, {
        toValue: Math.PI * 2,
        duration: MOTION.spinnerPeriod,
        easing: "linear",
      }),
    );
    anim.start();
    cleanup(() => {
      anim.stop();
    });
  });

  return (
    <Canvas
      class={props.class}
      style={{ width: px(), height: px(), flexShrink: 0 }}
      role="progressbar"
      accessibilityLabel={props.accessibilityLabel ?? t("ui.spinner.loading")}
      draw={(ctx, { width, height }) => {
        const cx = width / 2;
        const cy = height / 2;
        const radius = Math.min(cx, cy) - 1.5;
        ctx.lineWidth = 2;
        ctx.lineCap = "round";
        ctx.strokeStyle = resolveSpinnerColor(props.tone ?? "primary");
        ctx.globalAlpha = 0.2;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, angle, endAngle);
        ctx.stroke();
      }}
    />
  );
}
