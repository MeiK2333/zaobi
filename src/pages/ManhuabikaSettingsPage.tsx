import { cleanup, Scroll, signal, Text, View } from "nsh";
import { requestErrorCode, requestErrorMessage } from "../core/errors";
import { t } from "../core/i18n";
import {
  clearManhuabikaSession,
  manhuabikaSession,
  type ManhuabikaAccount,
} from "../core/manhuabikaSession";
import { signInManhuabika } from "../sources/manga/manhuabika";
import { SOURCE_INVALID_CREDENTIALS } from "../sources/types";
import { Badge, Button, Field, Input, PageHeading, Surface } from "../ui";

export type ManhuabikaSignIn = (email: string, password: string) => Promise<ManhuabikaAccount>;

export interface ManhuabikaSettingsPageProps {
  onBack: () => void;
  /** Signs in and stores the session. Defaults to the live Pica request. */
  signIn?: ManhuabikaSignIn;
}

export function ManhuabikaSettingsPage(props: ManhuabikaSettingsPageProps) {
  const email = signal(manhuabikaSession()?.account.email ?? "");
  const password = signal("");
  const emailError = signal<string | null>(null);
  const passwordError = signal<string | null>(null);
  const formError = signal<string | null>(null);
  const signingIn = signal(false);
  let disposed = false;
  cleanup(() => {
    disposed = true;
  });

  async function submit() {
    if (signingIn()) return;
    const trimmedEmail = email().trim();
    const enteredPassword = password();
    const nextEmailError = trimmedEmail ? null : t("manhuabika.emailRequired");
    const nextPasswordError = enteredPassword ? null : t("manhuabika.passwordRequired");
    emailError.set(nextEmailError);
    passwordError.set(nextPasswordError);
    formError.set(null);
    if (nextEmailError || nextPasswordError) return;

    signingIn.set(true);
    try {
      const signIn = props.signIn ?? signInManhuabika;
      await signIn(trimmedEmail, enteredPassword);
      if (disposed) return;
      password.set("");
    } catch (error) {
      if (disposed) return;
      formError.set(
        requestErrorCode(error) === SOURCE_INVALID_CREDENTIALS
          ? t("manhuabika.invalidCredentials")
          : requestErrorMessage(error),
      );
    } finally {
      if (!disposed) signingIn.set(false);
    }
  }

  async function logout() {
    if (signingIn()) return;
    await clearManhuabikaSession();
    if (!disposed) password.set("");
  }

  function signInView() {
    return (
      <Surface variant="card" class="gap-4">
        <Text class="text-sm text-muted-foreground">{t("manhuabika.description")}</Text>
        <Field label={t("manhuabika.email")} required error={emailError()}>
          <Input
            testID="manhuabika-email"
            value={email()}
            placeholder={t("manhuabika.email")}
            accessibilityLabel={t("manhuabika.email")}
            disabled={signingIn()}
            invalid={emailError() !== null}
            onChange={({ value }) => {
              email.set(value);
              emailError.set(null);
              formError.set(null);
            }}
            onSubmit={() => void submit()}
          />
        </Field>
        <Field label={t("manhuabika.password")} required error={passwordError()}>
          <Input
            testID="manhuabika-password"
            value={password()}
            placeholder={t("manhuabika.password")}
            accessibilityLabel={t("manhuabika.password")}
            masked
            disabled={signingIn()}
            invalid={passwordError() !== null}
            onChange={({ value }) => {
              password.set(value);
              passwordError.set(null);
              formError.set(null);
            }}
            onSubmit={() => void submit()}
          />
        </Field>
        {formError() ? (
          <Text accessibilityLiveRegion="polite" class="text-sm text-destructive">
            {formError()}
          </Text>
        ) : null}
        <View class="flex-row flex-wrap items-center gap-2">
          <Button
            testID="manhuabika-login"
            variant="primary"
            loading={signingIn()}
            onPress={() => void submit()}
          >
            {signingIn() ? t("manhuabika.loggingIn") : t("manhuabika.login")}
          </Button>
        </View>
        <Text class="text-xs text-muted-foreground">{t("manhuabika.registerHint")}</Text>
      </Surface>
    );
  }

  function signedInView(account: ManhuabikaAccount) {
    return (
      <Surface variant="card" class="gap-3">
        <Badge label={t("manhuabika.signedIn")} tone="success" />
        <View class="gap-0.5">
          {account.name ? (
            <Text class="text-base font-medium text-foreground">{account.name}</Text>
          ) : null}
          {account.email && account.email !== account.name ? (
            <Text class="text-sm text-muted-foreground">{account.email}</Text>
          ) : null}
        </View>
        <View class="flex-row flex-wrap items-center gap-2">
          <Button
            testID="manhuabika-logout"
            variant="outline"
            onPress={() => void logout()}
          >
            {t("manhuabika.logout")}
          </Button>
        </View>
      </Surface>
    );
  }

  return (
    <Scroll class="flex-1 w-full bg-background">
      <View class="w-full max-w-xl self-center">
        <PageHeading
          title={t("manhuabika.title")}
          start={
            <Button variant="ghost" size="lg" onPress={props.onBack}>
              {t("common.back")}
            </Button>
          }
        />
        <View class="mx-4 mb-4 gap-4">
          {manhuabikaSession()
            ? signedInView(manhuabikaSession()!.account)
            : signInView()}
        </View>
      </View>
    </Scroll>
  );
}
