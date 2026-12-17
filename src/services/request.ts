export class Invalid extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function parse(request: Request) {
  const { headers, body } = request;
  const origin = headers.get("origin");
  if (
    origin !== new URL(request.url).origin ||
    headers.get("sec-fetch-site") === "cross-site"
  )
    throw new Invalid(403, "Invalid origin.");
  const type = headers.get("content-type") ?? "";
  const format = type.split(";")[0].trim().toLowerCase();
  if (
    ![
      "application/x-www-form-urlencoded",
      "multipart/form-data",
      "application/json",
    ].includes(format)
  )
    throw new Invalid(415, "Use form data or JSON.");
  const max = 16384;
  const tooLarge = new Invalid(413, "Maximum request size is 16 KiB.");
  if (Number(headers.get("content-length")) > max) throw tooLarge;
  if (!body) throw new Invalid(400, "Missing body.");
  const reader = body.getReader();
  const buffer = new Uint8Array(max);
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.length > max) {
      void reader.cancel();
      throw tooLarge;
    }
    buffer.set(value, size);
    size += value.length;
  }
  try {
    const bytes = buffer.slice(0, size);
    const params = new URLSearchParams();
    if (format === "application/json") {
      const obj = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      );
      if (!obj || typeof obj !== "object" || Array.isArray(obj))
        throw new Error();
      for (const [key, value] of Object.entries(obj)) {
        if (typeof value !== "string") throw new Error();
        params.append(key, value);
      }
    } else {
      const form = await new Response(bytes, {
        headers: { "content-type": type },
      }).formData();
      for (const [key, value] of form.entries()) {
        if (typeof value !== "string") throw new Error();
        params.append(key, value);
      }
    }
    return params;
  } catch {
    throw new Invalid(400, "Expected text fields only.");
  }
}

export async function verify(
  secret: string,
  token: string,
  hostname: string,
  action: string,
) {
  if (!token || token.length > 2048) return false;
  if (!secret) throw new Error();
  const response = await fetch(
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    {
      method: "POST",
      body: new URLSearchParams({ secret, response: token }),
      signal: AbortSignal.timeout(6000),
      redirect: "manual",
    },
  );
  if (!response.ok) throw new Error();
  const result = await response.json<{
    success: boolean;
    hostname: string;
    action: string;
  }>();
  return (
    result.success && result.hostname === hostname && result.action === action
  );
}
