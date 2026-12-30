import { platform, Text, View } from "nsh";
import { t } from "nsh/i18n";
import {
  Checkbox as BaseCheckbox,
  Select as BaseSelect,
  Switch as BaseSwitch,
  type SelectEntry,
  type SelectItem,
} from "nsh/base";
import { Icon } from "./Icon";

export interface CheckboxProps {
  checked?: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  label?: string;
  accessibilityLabel?: string;
  testID?: string;
  class?: string;
  onChange?: (event: { checked: boolean }) => void;
}

export function Checkbox(props: CheckboxProps) {
  return (
    <BaseCheckbox
      testID={props.testID}
      checked={props.checked}
      indeterminate={props.indeterminate}
      disabled={props.disabled}
      invalid={props.invalid}
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      hitSlop={platform.desktop ? 2 : 8}
      onChange={props.onChange}
      class={[
        "flex-row items-center gap-2.5 disabled:opacity-50",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm",
        props.class ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
      indicatorClass={[
        "size-4.5 rounded-sm border items-center justify-center transition-colors duration-150 motion-reduce:transition-none",
        props.invalid ? "border-destructive" : "border-input",
        "bg-background checked:bg-primary checked:border-primary indeterminate:bg-primary indeterminate:border-primary",
      ].join(" ")}
      indicator={
        props.indeterminate ? (
          <Icon name="minus" size="xs" tone="primary-foreground" strokeWidth={2.5} />
        ) : props.checked ? (
          <Icon name="check" size="xs" tone="primary-foreground" strokeWidth={2.5} />
        ) : undefined
      }
    >
      {props.label ? <Text class="text-sm text-foreground">{props.label}</Text> : undefined}
    </BaseCheckbox>
  );
}

export interface SwitchProps {
  checked?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  label?: string;
  accessibilityLabel?: string;
  testID?: string;
  class?: string;
  onChange?: (event: { checked: boolean }) => void;
}

export function Switch(props: SwitchProps) {
  return (
    <BaseSwitch
      testID={props.testID}
      checked={props.checked}
      disabled={props.disabled}
      invalid={props.invalid}
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      hitSlop={platform.desktop ? 2 : 6}
      onChange={props.onChange}
      class={[
        "flex-row items-center gap-2.5 disabled:opacity-50",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-full",
        props.class ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
      trackClass="w-10 h-6 rounded-full p-0.5 bg-input checked:bg-primary transition-colors duration-200 motion-reduce:transition-none"
      thumbClass="size-5 rounded-full bg-background shadow-sm transition-transform duration-200 motion-reduce:transition-none checked:translate-x-4"
    >
      {props.label ? <Text class="text-sm text-foreground">{props.label}</Text> : undefined}
    </BaseSwitch>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps {
  items: readonly SelectOption[];
  value?: string | null;
  defaultValue?: string | null;
  placeholder?: string;
  disabled?: boolean;
  searchable?: boolean;
  accessibilityLabel?: string;
  testID?: string;
  class?: string;
  onChange?: (event: { value: string | null }) => void;
}

export function Select(props: SelectProps) {
  const selectItems = (): SelectItem[] =>
    props.items.map((item) => ({
      value: item.value,
      title: item.label,
      disabled: item.disabled,
    }));

  const currentLabel = () => {
    const selected = props.items.find((item) => item.value === props.value);
    return selected?.label ?? props.placeholder ?? t("ui.select.placeholder");
  };

  const triggerHeight = platform.desktop ? "min-h-8 px-3 text-sm" : "min-h-11 px-3.5 text-base";

  return (
    <BaseSelect
      testID={props.testID}
      items={selectItems()}
      value={props.value}
      defaultValue={props.defaultValue}
      placeholder={props.placeholder}
      disabled={props.disabled}
      searchable={props.searchable}
      accessibilityLabel={props.accessibilityLabel}
      onChange={props.onChange}
      class={props.class}
      popupClass="bg-popover border border-border rounded-xl shadow-lg p-1 transition-opacity duration-200 motion-reduce:transition-none"
      popupStartingClass="opacity-0"
      popupEndingClass="opacity-0 duration-120"
      backdropClass="bg-foreground/30"
      listClass="gap-0.5"
      itemClass="group flex-row items-center justify-between px-3 py-2 rounded-lg text-sm text-popover-foreground focus:bg-accent selected:bg-accent/70 disabled:opacity-50"
      renderItem={(entry: SelectEntry) => (
        <View class="flex-1 flex-row items-center justify-between gap-2">
          <Text class="text-sm text-popover-foreground">{entry.title}</Text>
          {entry.value === props.value ? <Icon name="check" size="xs" tone="primary" /> : null}
        </View>
      )}
      trigger={
        <View
          class={`flex-row items-center justify-between gap-2 bg-background border border-input rounded-(--radius) ${triggerHeight}`}
        >
          <Text class={props.value ? "text-foreground" : "text-muted-foreground"}>
            {currentLabel()}
          </Text>
          <Icon name="chevron-down" size="xs" tone="muted" />
        </View>
      }
    />
  );
}
