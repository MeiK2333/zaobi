import { type JSX, platform, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { Icon, type IconName, type IconSize, type IconTone } from "./Icon";
import { Spinner } from "./Display";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "destructive";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  selected?: boolean;
  leadingIcon?: IconName;
  trailingIcon?: IconName;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  tooltip?: JSX.Element;
  testID?: string;
  class?: string;
  children?: JSX.Element | string;
  onPress?: () => void;
}

export interface IconButtonProps {
  icon: IconName;
  accessibilityLabel: string;
  accessibilityHint?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  selected?: boolean;
  tooltip?: JSX.Element;
  testID?: string;
  class?: string;
  onPress?: () => void;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-primary hover:bg-primary/90 active:bg-primary/85 border border-transparent",
  secondary:
    "bg-secondary hover:bg-secondary/80 active:bg-secondary/70 border border-transparent",
  outline:
    "bg-background hover:bg-accent active:bg-accent/80 border border-border",
  ghost:
    "bg-transparent hover:bg-accent active:bg-accent/80 border border-transparent",
  destructive:
    "bg-destructive hover:bg-destructive/90 active:bg-destructive/85 border border-transparent",
};

const TEXT_VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: "text-primary-foreground",
  secondary: "text-secondary-foreground",
  outline: "text-foreground",
  ghost: "text-foreground",
  destructive: "text-destructive-foreground",
};

const ICON_TONE: Record<ButtonVariant, IconTone> = {
  primary: "primary-foreground",
  secondary: "secondary-foreground",
  outline: "foreground",
  ghost: "foreground",
  destructive: "destructive-foreground",
};

const SIZE_ICON: Record<ButtonSize, IconSize> = {
  sm: "xs",
  md: "sm",
  lg: "md",
};

function buttonSizeClasses(size: ButtonSize): string {
  if (platform.desktop) {
    switch (size) {
      case "sm":
        return "min-h-7 px-2.5 gap-1.5 rounded-md";
      case "lg":
        return "min-h-10 px-4 gap-2 rounded-(--radius)";
      default:
        return "min-h-8 px-3 gap-2 rounded-(--radius)";
    }
  }
  switch (size) {
    case "sm":
      return "min-h-9 px-3 gap-1.5 rounded-md";
    case "lg":
      return "min-h-12 px-5 gap-2.5 rounded-(--radius)";
    default:
      return "min-h-11 px-4 gap-2 rounded-(--radius)";
  }
}

function iconButtonSizeClasses(size: ButtonSize): string {
  if (platform.desktop) {
    switch (size) {
      case "sm":
        return "size-7 rounded-md";
      case "lg":
        return "size-10 rounded-(--radius)";
      default:
        return "size-8 rounded-(--radius)";
    }
  }
  switch (size) {
    case "sm":
      return "size-9 rounded-md";
    case "lg":
      return "size-12 rounded-(--radius)";
    default:
      return "size-11 rounded-(--radius)";
  }
}

function textSizeClass(size: ButtonSize): string {
  if (platform.desktop) {
    switch (size) {
      case "sm":
        return "text-xs";
      case "lg":
        return "text-base";
      default:
        return "text-sm";
    }
  }
  switch (size) {
    case "sm":
      return "text-sm";
    case "lg":
      return "text-lg";
    default:
      return "text-base";
  }
}

export function Button(props: ButtonProps) {
  const variant = () => props.variant ?? "secondary";
  const size = () => props.size ?? "md";
  const isDisabled = () => Boolean(props.disabled || props.loading);

  return (
    <BaseButton
      testID={props.testID}
      disabled={isDisabled()}
      busy={props.loading}
      selected={props.selected}
      accessibilityLabel={props.accessibilityLabel}
      accessibilityHint={props.accessibilityHint}
      tooltip={props.tooltip}
      hitSlop={platform.desktop ? 0 : 4}
      onPress={props.onPress}
      class={[
        "flex-row items-center justify-center transition-colors duration-150 motion-reduce:transition-none",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        "disabled:opacity-50",
        VARIANT_CLASSES[variant()],
        buttonSizeClasses(size()),
        props.class ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {props.loading ? (
        <Spinner size={SIZE_ICON[size()]} tone={ICON_TONE[variant()]} />
      ) : props.leadingIcon ? (
        <Icon name={props.leadingIcon} size={SIZE_ICON[size()]} tone={ICON_TONE[variant()]} />
      ) : null}
      {typeof props.children === "string" ? (
        <Text class={`font-medium ${textSizeClass(size())} ${TEXT_VARIANT_CLASSES[variant()]}`}>
          {props.children}
        </Text>
      ) : (
        <View class="flex-row items-center">{props.children}</View>
      )}
      {!props.loading && props.trailingIcon ? (
        <Icon name={props.trailingIcon} size={SIZE_ICON[size()]} tone={ICON_TONE[variant()]} />
      ) : null}
    </BaseButton>
  );
}

export function IconButton(props: IconButtonProps) {
  const variant = () => props.variant ?? "ghost";
  const size = () => props.size ?? "md";
  const isDisabled = () => Boolean(props.disabled || props.loading);

  return (
    <BaseButton
      testID={props.testID}
      disabled={isDisabled()}
      busy={props.loading}
      selected={props.selected}
      accessibilityLabel={props.accessibilityLabel}
      accessibilityHint={props.accessibilityHint}
      tooltip={props.tooltip}
      hitSlop={platform.desktop ? 0 : 4}
      onPress={props.onPress}
      class={[
        "items-center justify-center transition-colors duration-150 motion-reduce:transition-none",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        "disabled:opacity-50",
        VARIANT_CLASSES[variant()],
        iconButtonSizeClasses(size()),
        props.class ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {props.loading ? (
        <Spinner size={SIZE_ICON[size()]} tone={ICON_TONE[variant()]} />
      ) : (
        <Icon name={props.icon} size={SIZE_ICON[size()]} tone={ICON_TONE[variant()]} />
      )}
    </BaseButton>
  );
}
