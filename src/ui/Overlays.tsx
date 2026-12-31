import { type JSX, Text, View } from "nsh";
import {
  AlertDialog as BaseAlertDialog,
  Dialog as BaseDialog,
  Menu as BaseMenu,
  MenuItem as BaseMenuItem,
  MenuSeparator as BaseMenuSeparator,
  Popover as BasePopover,
  Sheet as BaseSheet,
  Submenu as BaseSubmenu,
  Toast as BaseToast,
  Tooltip as BaseTooltip,
} from "nsh/base";
import { Button } from "./Button";
import { Icon, type IconName } from "./Icon";

export const AlertDialog = BaseAlertDialog;

const POPOVER_SURFACE_CLASS =
  "bg-popover text-popover-foreground border border-border rounded-xl shadow-lg p-1.5 transition-opacity duration-200 motion-reduce:transition-none";

export interface MenuProps {
  open?: boolean;
  trigger: JSX.Element;
  testID?: string;
  children?: JSX.Element;
  onOpenChange?: (event: { open: boolean; reason: string }) => void;
}

export function Menu(props: MenuProps) {
  return (
    <BaseMenu
      testID={props.testID}
      open={props.open}
      trigger={props.trigger}
      onOpenChange={props.onOpenChange}
      popupClass={`${POPOVER_SURFACE_CLASS} min-w-44 gap-0.5`}
      popupStartingClass="opacity-0"
      popupEndingClass="opacity-0 duration-120"
      backdropClass="bg-foreground/30"
    >
      {props.children}
    </BaseMenu>
  );
}

export interface MenuItemProps {
  label: string;
  icon?: IconName;
  destructive?: boolean;
  disabled?: boolean;
  checked?: boolean;
  testID?: string;
  onSelect?: () => void;
}

export function MenuItem(props: MenuItemProps) {
  return (
    <BaseMenuItem
      testID={props.testID}
      destructive={props.destructive}
      disabled={props.disabled}
      checked={props.checked}
      onSelect={props.onSelect}
      class={[
        "group flex-row items-center gap-2 px-2.5 py-2 rounded-lg",
        "hover:bg-accent focus:bg-accent disabled:opacity-50",
        "data-destructive:hover:bg-destructive/10 data-destructive:focus:bg-destructive/10",
      ].join(" ")}
      indicator={
        props.checked !== undefined ? (
          <View class="size-4 items-center justify-center">
            {props.checked ? <Icon name="check" size="xs" tone="primary" /> : null}
          </View>
        ) : undefined
      }
    >
      {props.icon ? (
        <Icon
          name={props.icon}
          size="xs"
          tone={props.destructive ? "destructive" : "muted"}
        />
      ) : null}
      <Text
        class={
          props.destructive
            ? "text-sm text-destructive"
            : "text-sm text-popover-foreground"
        }
      >
        {props.label}
      </Text>
    </BaseMenuItem>
  );
}

export function MenuSeparator() {
  return <BaseMenuSeparator class="h-px bg-border my-1" />;
}

export interface SubmenuProps {
  label: string;
  children?: JSX.Element;
}

export function Submenu(props: SubmenuProps) {
  return (
    <BaseSubmenu
      trigger={
        <View class="flex-row items-center justify-between gap-2 px-2.5 py-2 rounded-lg hover:bg-accent focus:bg-accent">
          <Text class="text-sm text-popover-foreground">{props.label}</Text>
          <Icon name="chevron-right" size="xs" tone="muted" />
        </View>
      }
    >
      {props.children}
    </BaseSubmenu>
  );
}

export interface PopoverProps {
  open?: boolean;
  trigger: JSX.Element;
  testID?: string;
  class?: string;
  children?: JSX.Element;
  onOpenChange?: (event: { open: boolean; reason: string }) => void;
}

export function Popover(props: PopoverProps) {
  return (
    <BasePopover
      testID={props.testID}
      open={props.open}
      trigger={props.trigger}
      onOpenChange={props.onOpenChange}
      popupClass={`${POPOVER_SURFACE_CLASS} p-3 ${props.class ?? ""}`}
      popupStartingClass="opacity-0"
      popupEndingClass="opacity-0 duration-120"
    >
      {props.children}
    </BasePopover>
  );
}

export interface TooltipProps {
  text: string;
  placement?: "top" | "bottom" | "left" | "right";
}

export function Tooltip(props: TooltipProps) {
  return (
    <BaseTooltip
      placement={props.placement ?? "top"}
      class="bg-popover border border-border rounded-md px-2.5 py-1.5 shadow-md transition-opacity duration-150 motion-reduce:transition-none"
      startingClass="opacity-0"
      endingClass="opacity-0 duration-120"
    >
      <Text class="text-xs text-popover-foreground">{props.text}</Text>
    </BaseTooltip>
  );
}

export interface DialogProps {
  open: boolean;
  title: string;
  description?: string;
  role?: "dialog" | "alertdialog";
  testID?: string;
  footer?: JSX.Element;
  children?: JSX.Element;
  onOpenChange?: (event: { open: boolean; reason: string }) => void;
}

export function Dialog(props: DialogProps) {
  return (
    <BaseDialog
      testID={props.testID}
      open={props.open}
      role={props.role ?? "dialog"}
      animation="fade"
      accessibilityLabel={props.title}
      accessibilityDescription={props.description}
      onOpenChange={props.onOpenChange}
      backdropClass="bg-foreground/40"
      class="m-auto w-11/12 max-w-md bg-popover border border-border rounded-2xl p-5 shadow-xl gap-4"
    >
      <View class="gap-1">
        <Text class="text-lg font-semibold text-popover-foreground">{props.title}</Text>
        {props.description ? (
          <Text class="text-sm text-muted-foreground">{props.description}</Text>
        ) : null}
      </View>
      {props.children}
      {props.footer ? <View class="flex-row justify-end gap-2 pt-1">{props.footer}</View> : null}
    </BaseDialog>
  );
}

export interface SheetProps {
  open: boolean;
  title: string;
  description?: string;
  side?: "bottom" | "right" | "left" | "top";
  /** Allow a bottom sheet with scrollable content to expand from medium to large. */
  expandable?: boolean;
  testID?: string;
  footer?: JSX.Element;
  children?: JSX.Element;
  onOpenChange?: (event: { open: boolean; reason: string }) => void;
}

export function Sheet(props: SheetProps) {
  return (
    <BaseSheet
      testID={props.testID}
      open={props.open}
      side={props.side ?? "bottom"}
      detents={props.expandable ? ["medium", "large"] : undefined}
      closeOnSwipe={props.side === undefined || props.side === "bottom"}
      grabber={props.side === undefined || props.side === "bottom"}
      grabberClass="items-center py-2"
      grabberContent={<View class="w-9 h-1 rounded-full bg-border" />}
      accessibilityLabel={props.title}
      accessibilityDescription={props.description}
      onOpenChange={props.onOpenChange}
      backdropClass="bg-foreground/40"
      popupClass="bg-popover border-t border-border rounded-t-2xl px-5 pb-6 gap-4 shadow-xl"
      footer={props.footer}
      footerClass="pt-2"
    >
      <View class="gap-1">
        <Text class="text-lg font-semibold text-popover-foreground">{props.title}</Text>
        {props.description ? (
          <Text class="text-sm text-muted-foreground">{props.description}</Text>
        ) : null}
      </View>
      {props.children}
    </BaseSheet>
  );
}

export type ToastTone = "neutral" | "success" | "warning" | "destructive";

export interface ToastAction {
  label: string;
  testID?: string;
  onPress: () => void;
}

export interface ToastProps {
  title: string;
  description?: string;
  tone?: ToastTone;
  action?: ToastAction;
  testID?: string;
  onDismissRequest?: () => void;
}

export function Toast(props: ToastProps) {
  const tone = () => props.tone ?? "neutral";
  const iconName = (): IconName => {
    switch (tone()) {
      case "success":
        return "shield-check";
      case "warning":
      case "destructive":
        return "alert-circle";
      default:
        return "info";
    }
  };
  const iconTone = () => {
    switch (tone()) {
      case "success":
        return "success" as const;
      case "warning":
        return "warning" as const;
      case "destructive":
        return "destructive" as const;
      default:
        return "muted" as const;
    }
  };

  return (
    <BaseToast
      testID={props.testID}
      accessibilityLabel={props.description ? `${props.title}：${props.description}` : props.title}
      onDismissRequest={props.onDismissRequest}
      class="flex-row items-center gap-2.5 bg-popover border border-border rounded-xl px-4 py-3 shadow-lg transition-opacity duration-200 motion-reduce:transition-none"
      startingClass="opacity-0"
      endingClass="opacity-0 duration-120"
    >
      <Icon name={iconName()} size="sm" tone={iconTone()} />
      <View class="flex-1 min-w-0 gap-0.5">
        <Text class="text-sm font-medium text-popover-foreground">{props.title}</Text>
        {props.description ? (
          <Text class="text-xs text-muted-foreground">{props.description}</Text>
        ) : null}
      </View>
      {props.action ? (
        <Button
          testID={props.action.testID}
          variant="outline"
          size="sm"
          onPress={props.action.onPress}
        >
          {props.action.label}
        </Button>
      ) : null}
    </BaseToast>
  );
}
