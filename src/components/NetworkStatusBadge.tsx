import type { EchStatus } from "../core/bridge";
import { t } from "../core/i18n";
import { Badge, type BadgeTone, type IconName } from "../ui";

export type NetworkSecurity = "strict" | "partial" | "direct";

/**
 * Map the native network mode string to the privacy level shown to users.
 * Unknown modes fall back to `direct` so the app never overstates protection.
 */
export function networkSecurity(mode: string): NetworkSecurity {
  switch (mode) {
    case "ech":
      return "strict";
    case "partial":
      return "partial";
    default:
      return "direct";
  }
}

const TONE: Record<NetworkSecurity, BadgeTone> = {
  strict: "success",
  partial: "warning",
  direct: "warning",
};

const ICON: Record<NetworkSecurity, IconName> = {
  strict: "shield-check",
  partial: "alert-circle",
  direct: "wifi-off",
};

const LABEL_KEYS = {
  strict: "network.status.strict",
  partial: "network.status.partial",
  direct: "network.status.direct",
} as const satisfies Record<NetworkSecurity, string>;

const DESCRIPTION_KEYS = {
  strict: "network.status.description.strict",
  partial: "network.status.description.partial",
  direct: "network.status.description.direct",
} as const satisfies Record<NetworkSecurity, string>;

/** User-facing explanation of what the current privacy level protects against. */
export function networkSecurityDescription(security: NetworkSecurity): string {
  return t(DESCRIPTION_KEYS[security]);
}

export interface NetworkStatusBadgeProps {
  status: Pick<EchStatus, "mode"> & { ready?: boolean };
  testID?: string;
}

/** User-facing summary of the active connection's encryption level. */
export function NetworkStatusBadge(props: NetworkStatusBadgeProps) {
  const offline = () => props.status.ready === false;
  const security = () => networkSecurity(props.status.mode);
  return (
    <Badge
      testID={props.testID}
      label={offline() ? t("network.status.offline") : t(LABEL_KEYS[security()])}
      tone={offline() ? "neutral" : TONE[security()]}
      icon={offline() ? "wifi-off" : ICON[security()]}
    />
  );
}
