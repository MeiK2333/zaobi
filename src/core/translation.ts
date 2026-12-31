import { Http, type HttpFetchRequest, type HttpFetchResponse } from "./bridge";

/** Send only the supplied text, without source-site headers or a fixed source language. */
export async function translateBatch(
  texts: string[],
  fetch: (request: HttpFetchRequest) => Promise<HttpFetchResponse> = (request) => Http.fetch(request),
): Promise<string[]> {
  const response = await fetch({
    url: "https://edge.microsoft.com/translate/translatetext?to=zh-Hans&isEnterpriseClient=false",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(texts),
    timeoutMs: 20_000,
  });
  if (response.status !== 200) throw new Error(`Translation HTTP ${response.status}`);
  const rows: unknown = JSON.parse(response.bodyText);
  if (!Array.isArray(rows) || rows.length !== texts.length) throw new Error("Invalid translation count");
  return rows.map((row) => {
    const result = Array.isArray(row?.translations) ? row.translations[0] : null;
    if (result?.to !== "zh-Hans" || typeof result.text !== "string" || !result.text.trim()) {
      throw new Error("Invalid translation");
    }
    return result.text as string;
  });
}
