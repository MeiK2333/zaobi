import { t } from "../core/i18n";
import { Button, Empty } from "../ui";

export interface AdultContentNoticeProps {
  /** Human-readable source name shown in the explanation. */
  sourceName: string;
  /** Called when the user explicitly accepts the warning. */
  onConfirm: () => void;
}

/**
 * Recovery state for a source that requires adult-content confirmation.
 *
 * The owning page decides what confirming means and retries its own request; this notice only
 * explains the gate and exposes the explicit action.
 */
export function AdultContentNotice(props: AdultContentNoticeProps) {
  return (
    <Empty
      icon="alert-circle"
      title={t("adultContent.title")}
      description={t("adultContent.description", { source: props.sourceName })}
      action={
        <Button variant="primary" onPress={props.onConfirm}>
          {t("adultContent.confirm")}
        </Button>
      }
    />
  );
}
