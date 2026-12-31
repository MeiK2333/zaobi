import { mount } from "nsh";
import { saveManhuabikaSession } from "../src/core/manhuabikaSession";
import { ManhuabikaSettingsPage } from "../src/pages/ManhuabikaSettingsPage";
import { SOURCE_INVALID_CREDENTIALS } from "../src/sources/types";

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function signIn(email: string, password: string) {
  await delay(250);
  if (password !== "correct") {
    const error = new Error("invalid email or password") as Error & { code: string };
    error.code = SOURCE_INVALID_CREDENTIALS;
    throw error;
  }
  const account = { email, name: "Reader" };
  await saveManhuabikaSession("test-token", account);
  return account;
}

mount(() => <ManhuabikaSettingsPage onBack={() => undefined} signIn={signIn} />);
