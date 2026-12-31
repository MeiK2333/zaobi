import { platform } from "nsh";
import { Slider as BaseSlider, type SliderValue } from "nsh/base";

export interface SliderProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  accessibilityLabel: string;
  testID?: string;
  class?: string;
  onChange?: (event: { value: number }) => void;
  onChangeEnd?: (event: { value: number }) => void;
}

function numericValue(value: SliderValue): number {
  return typeof value === "number" ? value : value[0];
}

/** Semantic slider with the app's shared track and thumb treatment. */
export function Slider(props: SliderProps) {
  return (
    <BaseSlider
      testID={props.testID}
      value={props.value}
      min={props.min}
      max={props.max}
      step={props.step}
      disabled={props.disabled}
      accessibilityLabel={props.accessibilityLabel}
      class={`w-full ${props.class ?? ""}`}
      trackClass={platform.desktop ? "h-6 justify-center" : "h-11 justify-center"}
      indicatorClass="h-1.5 rounded-full bg-muted"
      rangeClass="rounded-full bg-primary"
      thumbClass={[
        "size-4 rounded-full border-2 border-primary bg-background shadow-sm",
        "transition-colors duration-120 motion-reduce:transition-none",
        "hover:border-primary active:bg-primary data-dragging:bg-primary",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      ].join(" ")}
      onChange={({ value }) => props.onChange?.({ value: numericValue(value) })}
      onChangeEnd={({ value }) => props.onChangeEnd?.({ value: numericValue(value) })}
    />
  );
}
