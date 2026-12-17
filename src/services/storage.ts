import type { FormDefinition } from "./validation.js";

export interface Job {
  id: string;
  index: number;
}
export interface Bindings {
  FORMS_DB: D1Database;
  FORMS_QUEUE: Queue<Job>;
  TURNSTILE_SECRET_KEY: string;
  WHATSAPP_ACCESS_TOKEN: string;
  WHATSAPP_PHONE_NUMBER_ID: string;
  WHATSAPP_GRAPH_VERSION: string;
}
export type Alert = Omit<
  NonNullable<FormDefinition["whatsapp"]>,
  "recipients"
> & {
  to: string;
  state: "pending" | "sending" | "accepted" | "retry" | "failed" | "unknown";
  history: { at: number; state: string; code?: number; wamid?: string }[];
};
export interface Row {
  name: string | null;
  phone: string | null;
  email: string | null;
  message: string | null;
  metadata: string;
  notifications: string;
}
export async function save(
  env: Bindings,
  site: string,
  form: string,
  definition: FormDefinition,
  data: Record<string, string>,
) {
  const { name, phone, email, message, ...extra } = data;
  const id = crypto.randomUUID();
  const wa = definition.whatsapp;
  const notifications: Alert[] = wa
    ? wa.recipients.map((to) => ({
        to,
        template: wa.template,
        language: wa.language,
        body: wa.body,
        state: "pending",
        history: [],
      }))
    : [];
  // Identical content within a two-minute UTC bucket shares a database constraint.
  const canonical = JSON.stringify([
    Math.floor(Date.now() / 120000),
    Object.entries(data).sort(([a], [b]) => a.localeCompare(b)),
  ]);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical),
  );
  const key = Array.from(new Uint8Array(digest), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
  const result = await env.FORMS_DB.prepare(
    `INSERT INTO zaplytic_submissions
    (id,site_id,form_id,dedupe_key,name,phone,email,message,metadata,notifications)
    VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(site_id,form_id,dedupe_key) DO NOTHING`,
  )
    .bind(
      id,
      site,
      form,
      key,
      name ?? null,
      phone ?? null,
      email ?? null,
      message ?? null,
      JSON.stringify(extra),
      JSON.stringify(notifications),
    )
    .run();
  if (!result.meta.changes) return;
  if (notifications.length) {
    try {
      await env.FORMS_QUEUE.sendBatch(
        notifications.map((_, index) => ({ body: { id, index } })),
      );
    } catch {
      // The scheduled recovery handler can re-enqueue persisted pending jobs.
      console.error("astro-forms: queue submission failed");
    }
  }
}
