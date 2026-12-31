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
  signal,
  Text,
  token,
  View,
  windowSize,
} from "nsh";
import { Button as BaseButton } from "nsh/base";
import { titleBar } from "nsh/desktop";
import { t } from "nsh/i18n";
import { Button } from "./Button";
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

export interface PageHeadingProps {
  title: string;
  subtitle?: string;
  width?: "wide" | "narrow" | "full";
  /** Reserve desktop title bar inset when no wide sidebar is shown (e.g. fullscreen readers). */
  fullscreen?: boolean;
  onBack?: () => void;
  backLabel?: string;
  backTestID?: string;
  start?: JSX.Element;
  end?: JSX.Element;
  class?: string;
}

/** Shared sticky page heading with unified back action, alignment axis, and desktop window drag. */
export function PageHeading(props: PageHeadingProps) {
  const maxW = () => {
    if (props.width === "full") return "";
    return props.width === "narrow" ? "max-w-2xl" : "max-w-5xl";
  };
  const padX = () => (platform.desktop || windowSize().width >= 640 ? "px-6" : "px-4");
  const needsTitleBarSpacer = () =>
    platform.desktop &&
    titleBar().height > 0 &&
    (Boolean(props.fullscreen) || windowSize().width < 768);

  return (
    <View class={`w-full bg-background border-b border-border ${props.class ?? ""}`}>
      {needsTitleBarSpacer() ? (
        <View
          desktop={{ windowDrag: true }}
          style={{ height: titleBar().height }}
          class="w-full"
        />
      ) : null}
      <View
        desktop={{ windowDrag: true }}
        class={`w-full ${maxW()} self-center flex-row items-center gap-3 ${padX()} py-3`}
      >
        {props.start ??
          (props.onBack ? (
            <Button
              testID={props.backTestID}
              variant="ghost"
              size={platform.desktop ? "md" : "lg"}
              leadingIcon="chevron-left"
              onPress={props.onBack}
            >
              {props.backLabel ?? t("common.back")}
            </Button>
          ) : null)}
        <View class="flex-1 min-w-0 gap-0.5">
          <Text class="text-xl font-semibold text-foreground line-clamp-1">{props.title}</Text>
          {props.subtitle ? (
            <Text class="text-xs text-muted-foreground line-clamp-1">{props.subtitle}</Text>
          ) : null}
        </View>
        {props.end}
      </View>
    </View>
  );
}

export interface PageContainerProps {
  width?: "wide" | "narrow";
  class?: string;
  children?: JSX.Element;
}

/** Shared content container enforcing the two-tier width system and 4pt padding scale. */
export function PageContainer(props: PageContainerProps) {
  const maxW = () => (props.width === "narrow" ? "max-w-2xl" : "max-w-5xl");
  const pad = () => (platform.desktop || windowSize().width >= 640 ? "px-6 py-6" : "px-4 py-4");
  return (
    <View class={`w-full ${maxW()} self-center ${pad()} gap-4 ${props.class ?? ""}`}>
      {props.children}
    </View>
  );
}

export interface SectionHeadingProps {
  title: string;
  end?: JSX.Element;
  class?: string;
}

/** Unified section label used across settings, detail, and management views. */
export function SectionHeading(props: SectionHeadingProps) {
  return (
    <View class={`flex-row items-center justify-between gap-2 px-1 ${props.class ?? ""}`}>
      <Text class="text-xs font-medium text-muted-foreground">{props.title}</Text>
      {props.end}
    </View>
  );
}

export interface CardButtonProps {
  testID?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  disabled?: boolean;
  selected?: boolean;
  class?: string;
  children?: JSX.Element;
  onPress?: () => void;
}

/** Semantic interactive card built on nsh/base Button for whole-card navigation. */
export function CardButton(props: CardButtonProps) {
  return (
    <BaseButton
      testID={props.testID}
      accessibilityLabel={props.accessibilityLabel}
      accessibilityHint={props.accessibilityHint}
      disabled={props.disabled}
      selected={props.selected}
      onPress={props.onPress}
      class={[
        "bg-card border border-border rounded-xl transition-colors duration-150 motion-reduce:transition-none",
        "hover:bg-accent/40 active:bg-accent/70 selected:bg-accent disabled:opacity-50",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        props.class ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {props.children}
    </BaseButton>
  );
}

export interface ListItemProps {
  /** Prominent entry point with a larger icon and a disclosure indicator. */
  variant?: "default" | "entry";
  title: string;
  subtitle?: string;
  leading?: JSX.Element;
  leadingIcon?: IconName;
  /** Brand image shown in place of `leadingIcon`; decorative, since the item's title names it. */
  leadingImage?: ImageAsset;
  trailingText?: string;
  /** Non-interactive trailing content (e.g. badges) rendered inside the row. */
  trailing?: JSX.Element;
  /** Interactive trailing control (e.g. IconButton, Button, Checkbox) rendered as a sibling outside BaseButton. */
  endAction?: JSX.Element;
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
    <View class="flex-1 flex-row items-center gap-3 min-w-0">
      {props.leading ? (
        props.leading
      ) : props.leadingImage ? (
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
      <View class="flex-1 min-w-0 gap-0.5">
        <Text class={entry ? "text-base font-semibold text-foreground line-clamp-1" : "text-sm font-medium text-foreground line-clamp-2"}>{props.title}</Text>
        {props.subtitle ? (
          <Text class={entry ? "text-sm text-muted-foreground line-clamp-1" : "text-xs text-muted-foreground line-clamp-1"}>{props.subtitle}</Text>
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
    const button = (
      <BaseButton
        testID={props.testID}
        accessibilityLabel={entry ? props.title : undefined}
        accessibilityHint={entry ? props.subtitle : undefined}
        selected={props.selected}
        disabled={props.disabled}
        onPress={props.onPress}
        class={[
          props.endAction ? "flex-1 min-w-0" : "",
          "flex-row items-center rounded-lg transition-colors duration-120 motion-reduce:transition-none",
          "hover:bg-accent/60 active:bg-accent selected:bg-accent disabled:opacity-50",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          rowPadding,
          props.endAction ? "" : (props.class ?? ""),
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {content}
      </BaseButton>
    );
    if (props.endAction) {
      return (
        <View class={`flex-row items-center gap-2 ${props.class ?? ""}`}>
          {button}
          <View class="flex-row items-center gap-1.5 pr-1">{props.endAction}</View>
        </View>
      );
    }
    return button;
  }

  return (
    <View
      testID={props.testID}
      class={`flex-row items-center gap-2 rounded-lg ${rowPadding} ${props.class ?? ""}`}
    >
      {content}
      {props.endAction ? <View class="flex-row items-center gap-1.5">{props.endAction}</View> : null}
    </View>
  );
}

export interface SortableDropEvent {
  draggedId: string;
  targetId: string;
  position: "before" | "after";
}

export interface SortableListItemProps {
  /** Stable domain ID carried in the drag payload. */
  itemId: string;
  /** Namespace ensuring only items from the same list accept each other. */
  dragGroup: string;
  title: string;
  subtitle?: string;
  leadingImage?: ImageAsset;
  leadingIcon?: IconName;
  /** De-emphasizes content (e.g. hidden items) while keeping trailing controls clear. */
  dimmed?: boolean;
  /** Trailing interactive controls (e.g. move up/down buttons and visibility switch). */
  endAction?: JSX.Element;
  testID?: string;
  class?: string;
  onDropItem?: (event: SortableDropEvent) => void;
}

interface SortableDragPayload {
  group: string;
  id: string;
}

function isMatchingDragPayload(value: unknown, group: string, selfId: string): value is SortableDragPayload {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<SortableDragPayload>;
  return candidate.group === group && typeof candidate.id === "string" && candidate.id !== selfId;
}

/** Single-column sortable row with native drag-and-drop and zero-shift insertion indicator. */
export function SortableListItem(props: SortableListItemProps) {
  const dropPosition = signal<"before" | "after" | null>(null);
  const rowHeight = platform.desktop ? "min-h-12 px-3 py-2" : "min-h-14 px-3.5 py-2.5";

  const preview = (
    <View class="flex-row items-center gap-2.5 bg-popover border border-primary/40 rounded-xl px-3 py-2 shadow-lg">
      <Icon name="grip-vertical" size="sm" tone="muted" />
      {props.leadingImage ? (
        <View class="size-7 rounded-lg bg-accent overflow-hidden">
          <Image
            src={props.leadingImage}
            fadeDuration={0}
            class="w-full h-full"
            style={{ objectFit: "contain" }}
            accessibilityElementsHidden
          />
        </View>
      ) : props.leadingIcon ? (
        <View class="size-7 rounded-lg bg-accent items-center justify-center">
          <Icon name={props.leadingIcon} size="sm" tone="primary" />
        </View>
      ) : null}
      <Text class="text-sm font-semibold text-popover-foreground">{props.title}</Text>
    </View>
  );

  return (
    <View
      testID={props.testID}
      class={`w-full gap-1 ${props.class ?? ""}`}
      canDrop={(value) => isMatchingDragPayload(value, props.dragGroup, props.itemId)}
      onDragOver={(e) => dropPosition.set(e.y < e.height / 2 ? "before" : "after")}
      onDragLeave={() => dropPosition.set(null)}
      onDrop={(e) => {
        const position = e.y < e.height / 2 ? "before" : "after";
        dropPosition.set(null);
        if (isMatchingDragPayload(e.value, props.dragGroup, props.itemId)) {
          props.onDropItem?.({ draggedId: e.value.id, targetId: props.itemId, position });
        }
      }}
    >
      <View
        accessibilityElementsHidden
        class={
          dropPosition() === "before"
            ? "h-0.5 w-full rounded-full bg-primary transition-colors duration-120 motion-reduce:transition-none"
            : "h-0.5 w-full rounded-full bg-transparent transition-colors duration-120 motion-reduce:transition-none"
        }
      />
      <View
        class={`flex-row items-center gap-2.5 bg-card border border-border rounded-xl ${rowHeight}`}
      >
        <View
          dragValue={{ group: props.dragGroup, id: props.itemId }}
          dragPreview={preview}
          class={[
            "flex-1 flex-row items-center gap-3 min-w-0 transition-opacity duration-150 motion-reduce:transition-none",
            "data-dragging:opacity-40",
            props.dimmed ? "opacity-50" : "",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          <View class="size-6 items-center justify-center">
            <Icon name="grip-vertical" size="sm" tone="muted" />
          </View>
          {props.leadingImage ? (
            <View class="size-9 rounded-lg bg-accent overflow-hidden">
              <Image
                src={props.leadingImage}
                fadeDuration={0}
                class="w-full h-full"
                style={{ objectFit: "contain" }}
                accessibilityElementsHidden
              />
            </View>
          ) : props.leadingIcon ? (
            <View class="size-9 rounded-lg bg-accent items-center justify-center">
              <Icon name={props.leadingIcon} size="md" tone="primary" />
            </View>
          ) : null}
          <View class="flex-1 min-w-0 gap-0.5">
            <Text class="text-sm font-semibold text-foreground line-clamp-1">{props.title}</Text>
            {props.subtitle ? (
              <Text class="text-xs text-muted-foreground line-clamp-1">{props.subtitle}</Text>
            ) : null}
          </View>
        </View>
        {props.endAction ? <View class="flex-row items-center gap-1">{props.endAction}</View> : null}
      </View>
      <View
        accessibilityElementsHidden
        class={
          dropPosition() === "after"
            ? "h-0.5 w-full rounded-full bg-primary transition-colors duration-120 motion-reduce:transition-none"
            : "h-0.5 w-full rounded-full bg-transparent transition-colors duration-120 motion-reduce:transition-none"
        }
      />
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
