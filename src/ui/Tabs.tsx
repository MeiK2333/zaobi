import { type JSX, platform, Text, View } from "nsh";
import {
  Tab as BaseTab,
  Tabs as BaseTabs,
  Toggle as BaseToggle,
  ToggleGroup as BaseToggleGroup,
} from "nsh/base";
import { Icon, type IconName } from "./Icon";

export type TabsVariant = "underline" | "pill";

export interface TabsProps {
  variant?: TabsVariant;
  accessibilityLabel?: string;
  testID?: string;
  class?: string;
  children?: JSX.Element;
}

export function Tabs(props: TabsProps) {
  const variant = () => props.variant ?? "pill";

  return (
    <BaseTabs
      testID={props.testID}
      orientation="horizontal"
      accessibilityLabel={props.accessibilityLabel}
      class={[
        "flex-row items-center",
        variant() === "pill" ? "bg-muted p-1 rounded-(--radius) gap-1" : "border-b border-border gap-4",
        props.class ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
      indicatorClass={
        variant() === "pill"
          ? "inset-y-1 bg-card rounded-md shadow-xs"
          : "bottom-0 h-[2px] bg-primary rounded-full"
      }
    >
      {props.children}
    </BaseTabs>
  );
}

export interface TabProps {
  selected?: boolean;
  disabled?: boolean;
  label: string;
  /** Optional icon shown above a smaller label, for bar-style navigation. */
  icon?: IconName;
  testID?: string;
  class?: string;
  onPress?: () => void;
}

export function Tab(props: TabProps) {
  const padding = props.icon
    ? platform.desktop
      ? "px-3 py-1.5"
      : "px-3 py-2"
    : platform.desktop
      ? "px-3 py-1.5"
      : "px-3.5 py-2.5";
  const labelClass = props.icon
    ? "text-[11px]"
    : platform.desktop
      ? "text-sm"
      : "text-base";

  return (
    <BaseTab
      testID={props.testID}
      selected={props.selected}
      disabled={props.disabled}
      onPress={props.onPress}
      class={[
        "group items-center justify-center rounded-md disabled:opacity-50",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        padding,
        props.class ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {props.icon ? (
        <View class="items-center justify-center gap-0.5">
          <Icon
            name={props.icon}
            size="md"
            tone={props.selected ? "primary" : "muted"}
          />
          <Text class={`${labelClass} font-medium text-muted-foreground group-selected:text-foreground`}>
            {props.label}
          </Text>
        </View>
      ) : (
        <Text class={`${labelClass} font-medium text-muted-foreground group-selected:text-foreground`}>
          {props.label}
        </Text>
      )}
    </BaseTab>
  );
}

export interface ToggleGroupProps {
  accessibilityLabel?: string;
  disabled?: boolean;
  testID?: string;
  class?: string;
  children?: JSX.Element;
}

export function ToggleGroup(props: ToggleGroupProps) {
  return (
    <BaseToggleGroup
      testID={props.testID}
      disabled={props.disabled}
      accessibilityLabel={props.accessibilityLabel}
      class={`flex-row items-center gap-1 bg-muted p-1 rounded-(--radius) ${props.class ?? ""}`}
    >
      {props.children}
    </BaseToggleGroup>
  );
}

export interface ToggleProps {
  pressed?: boolean;
  disabled?: boolean;
  label: string;
  /** Optional icon stacked above the label for button-style option pickers. */
  icon?: IconName;
  testID?: string;
  class?: string;
  onChange?: (event: { pressed: boolean }) => void;
}

export function Toggle(props: ToggleProps) {
  const padding = props.icon
    ? platform.desktop
      ? "px-3 py-2 text-xs"
      : "px-3 py-2.5 text-sm"
    : platform.desktop
      ? "px-2.5 py-1 text-xs"
      : "px-3.5 py-2 text-sm";

  return (
    <BaseToggle
      testID={props.testID}
      pressed={props.pressed}
      disabled={props.disabled}
      onChange={props.onChange}
      class={[
        "group items-center justify-center rounded-md transition-colors duration-150 motion-reduce:transition-none",
        "aria-pressed:bg-card aria-pressed:shadow-xs disabled:opacity-50",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        padding,
        props.class ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {props.icon ? (
        <View class="items-center justify-center gap-1.5">
          <Icon
            name={props.icon}
            size="md"
            tone={props.pressed ? "primary" : "muted"}
          />
          <Text class="font-medium text-muted-foreground group-aria-pressed:text-foreground">
            {props.label}
          </Text>
        </View>
      ) : (
        <Text class="font-medium text-muted-foreground group-aria-pressed:text-foreground">
          {props.label}
        </Text>
      )}
    </BaseToggle>
  );
}
