import { expect, test } from "nsh/test";
import { setLocale } from "nsh/i18n";
import {
  SOURCE_INVALID_CREDENTIALS,
  SOURCE_LOGIN_REQUIRED,
  httpStatusError,
  requestErrorMessage,
} from "./src/core/errors";

test("Common HTTP failures explain what happened and how to recover", () => {
  setLocale("zh-CN");

  const rateLimited = httpStatusError(429, "https://example.com/");
  expect(rateLimited.message).toBe("HTTP 429 from https://example.com/");
  expect(rateLimited.code).toBe("ERR_HTTP_STATUS");
  expect(rateLimited.status).toBe(429);
  expect(requestErrorMessage(rateLimited)).toBe(
    "请求过于频繁，站点暂时限制了访问（HTTP 429）。请稍后重试。",
  );
  expect(requestErrorMessage(httpStatusError(403, "https://example.com/"))).toBe(
    "站点拒绝了这次访问（HTTP 403）。这可能需要登录，或触发了站点的访问限制。",
  );
  expect(requestErrorMessage(httpStatusError(503, "https://example.com/"))).toBe(
    "站点服务器出错（HTTP 503），请稍后重试。",
  );
  expect(requestErrorMessage(httpStatusError(418, "https://example.com/"))).toBe(
    "站点无法完成这次请求（HTTP 418）。",
  );
});

test("Stored failures and native connection errors stay readable", () => {
  setLocale("zh-CN");

  expect(requestErrorMessage("HTTP 429 from https://example.com/")).toBe(
    "请求过于频繁，站点暂时限制了访问（HTTP 429）。请稍后重试。",
  );
  expect(
    requestErrorMessage("network request to https://example.com/ failed: error sending request for url"),
  ).toBe("无法连接到站点，请检查网络连接后重试。");
  expect(
    requestErrorMessage(
      Object.assign(new Error("network request to https://example.com/ failed"), {
        code: "ERR_NETWORK",
      }),
    ),
  ).toBe("无法连接到站点，请检查网络连接后重试。");
});

test("Source sign-in failures explain the required action", () => {
  setLocale("zh-CN");

  expect(
    requestErrorMessage(
      Object.assign(new Error("sign-in required"), { code: SOURCE_LOGIN_REQUIRED }),
    ),
  ).toBe("此内容源需要登录，请在站点设置中登录后重试。");
  expect(
    requestErrorMessage(
      Object.assign(new Error("invalid credentials"), { code: SOURCE_INVALID_CREDENTIALS }),
    ),
  ).toBe("邮箱或密码不正确。");
});
