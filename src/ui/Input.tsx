import { type JSX, platform, Text, View } from "nsh";
import { Input as BaseInput, type InputProps as BaseInputProps } from "nsh/base";

export type InputSize = "sm" | "md" | "lg";

export interface InputProps {
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  size?: InputSize;
  disabled?: boolean;
  readonly?: boolean;
  invalid?: boolean;
  masked?: boolean;
  maxLength?: number;
  accessibilityLabel?: string;
  testID?: string;
  class?: string;
  onChange?: BaseInputProps["onChange"];
  onSubmit?: BaseInputProps["onSubmit"];
  onFocus?: BaseInputProps["onFocus"];
  onBlur?: BaseInputProps["onBlur"];
}

export interface TextareaProps extends Omit<InputProps, "masked" | "onSubmit"> {
  rows?: number;
}

export interface FieldProps {
  label: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
  class?: string;
  children?: JSX.Element;
}

function inputSizeClasses(size: InputSize): string {
  if (platform.desktop) {
    switch (size) {
      case "sm":
        return "min-h-7 px-2.5 text-xs rounded-md";
      case "lg":
        return "min-h-10 px-3.5 text-base rounded-(--radius)";
      default:
        return "min-h-8 px-3 text-sm rounded-(--radius)";
    }
  }
  switch (size) {
    case "sm":
      return "min-h-9 px-3 text-sm rounded-md";
    case "lg":
      return "min-h-12 px-4 text-lg rounded-(--radius)";
    default:
      return "min-h-11 px-3.5 text-base rounded-(--radius)";
  }
}

export function Input(props: InputProps) {
  const size = () => props.size ?? "md";

  return (
    <BaseInput
      testID={props.testID}
      value={props.value}
      defaultValue={props.defaultValue}
      placeholder={props.placeholder}
      disabled={props.disabled}
      readonly={props.readonly}
      masked={props.masked}
      maxLength={props.maxLength}
      accessibilityLabel={props.accessibilityLabel}
      onChange={props.onChange}
      onSubmit={props.onSubmit}
      onFocus={props.onFocus}
      onBlur={props.onBlur}
      class={[
        "bg-background text-foreground placeholder:text-muted-foreground border",
        "focus:outline-none focus:ring-2 focus:ring-ring",
        "disabled:opacity-50",
        props.readonly ? "bg-muted" : "",
        props.invalid ? "border-destructive focus:ring-destructive" : "border-input",
        inputSizeClasses(size()),
        props.class ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    />
  );
}

export function Textarea(props: TextareaProps) {
  const size = () => props.size ?? "md";
  const minHeight = () => (props.rows ?? 3) * 22 + 16;

  return (
    <BaseInput
      testID={props.testID}
      multiline
      value={props.value}
      defaultValue={props.defaultValue}
      placeholder={props.placeholder}
      disabled={props.disabled}
      readonly={props.readonly}
      maxLength={props.maxLength}
      accessibilityLabel={props.accessibilityLabel}
      onChange={props.onChange}
      onFocus={props.onFocus}
      onBlur={props.onBlur}
      style={{ minHeight: minHeight() }}
      class={[
        "bg-background text-foreground placeholder:text-muted-foreground border py-2",
        "focus:outline-none focus:ring-2 focus:ring-ring",
        "disabled:opacity-50",
        props.readonly ? "bg-muted" : "",
        props.invalid ? "border-destructive focus:ring-destructive" : "border-input",
        inputSizeClasses(size()),
        props.class ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    />
  );
}

export function Field(props: FieldProps) {
  return (
    <View class={`gap-1.5 ${props.class ?? ""}`}>
      <View class="flex-row items-center gap-1">
        <Text class="text-sm font-medium text-foreground">{props.label}</Text>
        {props.required ? <Text class="text-sm text-destructive">*</Text> : null}
      </View>
      {props.children}
      {props.error ? (
        <Text accessibilityLiveRegion="polite" class="text-xs text-destructive">
          {props.error}
        </Text>
      ) : props.hint ? (
        <Text class="text-xs text-muted-foreground">{props.hint}</Text>
      ) : null}
    </View>
  );
}
