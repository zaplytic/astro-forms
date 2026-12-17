import type { Alert, Bindings, Row } from "./storage.js";

export async function deliver(
  env: Bindings,
  alert: Alert,
  row: Row,
): Promise<{
  state: "accepted" | "retry" | "unknown" | "failed";
  code?: number;
  wamid?: string;
}> {
  const {
    WHATSAPP_ACCESS_TOKEN: token,
    WHATSAPP_PHONE_NUMBER_ID: sender,
    WHATSAPP_GRAPH_VERSION: version,
  } = env;
  if (!token || !/^\d+$/.test(sender) || !/^v\d+\.0$/.test(version))
    return { state: "failed" };
  const data = {
    __proto__: null,
    ...JSON.parse(row.metadata),
    name: row.name,
    email: row.email,
    phone: row.phone,
    message: row.message,
  };
  const parameters = alert.body.map((key) => ({
    type: "text",
    text: data[key]?.replace(/\s+/g, " ") || "-",
  }));
  try {
    const response = await fetch(
      `https://graph.facebook.com/${version}/${sender}/messages`,
      {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(10000),
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: alert.to,
          type: "template",
          template: {
            name: alert.template,
            language: { code: alert.language },
            components: parameters.length ? [{ type: "body", parameters }] : [],
          },
        }),
      },
    );
    const result = await response
      .json<{
        messages?: { id: string }[];
        error?: { code: number; is_transient?: boolean };
      }>()
      .catch(() => null);
    const wamid = result?.messages?.[0]?.id;
    if (response.ok)
      return wamid ? { state: "accepted", wamid } : { state: "unknown" };
    const code = result?.error?.code ?? response.status;
    const transient =
      response.status === 429 ||
      response.status >= 500 ||
      result?.error?.is_transient ||
      [130429, 131056, 131048].includes(code);
    return { state: transient ? "retry" : "failed", code };
  } catch {
    // A transport failure can occur after Meta has accepted a request.
    return { state: "unknown" };
  }
}
