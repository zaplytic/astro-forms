import { env } from "cloudflare:workers";
import config from "virtual:zaplytic-forms";
import { validate } from "../services/validation.js";
import { save, type Bindings } from "../services/storage.js";
import { Invalid, parse, verify } from "../services/request.js";

export async function POST({
  request,
  params,
}: {
  request: Request;
  params: { form?: string };
}) {
  const json =
    request.headers.get("accept")?.includes("application/json") ||
    request.headers.get("content-type")?.startsWith("application/json");
  const headers = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  function reply(
    status: number,
    message: string,
    errors?: Record<string, string>,
  ) {
    if (json)
      return Response.json(
        { ok: status < 300, message, errors },
        { status, headers },
      );
    const details = Object.entries(errors ?? {}).map(
      ([key, value]) => key + " – " + value,
    );
    return new Response([message, ...details].join("\n"), {
      status,
      headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  try {
    const id = params.form ?? "";
    if (!Object.hasOwn(config.forms, id)) return reply(404, "Unknown form.");
    const form = config.forms[id];
    const input = await parse(request);
    const { data, errors } = validate(form, input);
    if (Object.keys(errors).length)
      return reply(422, "Check the submitted fields.", errors);
    const bindings = env as unknown as Bindings;
    if (
      !(await verify(
        bindings.TURNSTILE_SECRET_KEY,
        input.get("cf-turnstile-response") ?? "",
        new URL(request.url).hostname,
        id,
      ))
    )
      return reply(403, "Please complete a new Turnstile challenge.");
    await save(bindings, config.siteId, id, form, data);
    if (!json && form.successRedirect)
      return new Response(null, {
        status: 303,
        headers: { ...headers, Location: form.successRedirect },
      });
    return reply(200, "Submission received.");
  } catch (error) {
    if (error instanceof Invalid) return reply(error.status, error.message);
    return reply(503, "Submission could not be confirmed. Please try again.");
  }
}
