import type { Alert, Bindings, Job, Row } from "../services/storage.js";
import { deliver } from "../services/whatsapp.js";

async function processJob(env: Bindings, site: string, { id, index }: Job) {
  if (!Number.isSafeInteger(index) || index < 0 || typeof id !== "string")
    return;
  const path = `$[${index}]`;
  const at = Date.now();
  const row = await env.FORMS_DB.prepare(
    `
    UPDATE zaplytic_submissions SET notifications=json_set(notifications,
      ?1 || '.state','sending',?1 || '.history[#]',json_object('at',?2,'state','sending'))
    WHERE id=?3 AND site_id=?4 AND json_extract(notifications,?1 || '.state') IN ('pending','retry')
    RETURNING name,phone,email,message,metadata,notifications
  `,
  )
    .bind(path, at, id, site)
    .first<Row>();
  if (!row) return;
  const alert: Alert = JSON.parse(row.notifications)[index];
  const outcome = await deliver(env, alert, row);
  if (outcome.state === "retry" && alert.history.length >= 5)
    outcome.state = "failed";
  await env.FORMS_DB.prepare(
    `
    UPDATE zaplytic_submissions SET notifications=json_set(notifications,
      ?1 || '.state',?2,?1 || '.history[#-1]',json(?3))
    WHERE id=?4 AND site_id=?5 AND json_extract(notifications,?1 || '.history[#-1].at')=?6
  `,
  )
    .bind(path, outcome.state, JSON.stringify({ at, ...outcome }), id, site, at)
    .run();
  if (outcome.state === "retry") return 30 * 2 ** (alert.history.length - 1);
}

export function handlers(site: string) {
  return {
    async queue(batch: MessageBatch<Job>, env: Bindings) {
      for (const message of batch.messages) {
        try {
          const delaySeconds = await processJob(env, site, message.body);
          if (delaySeconds) message.retry({ delaySeconds });
          else message.ack();
        } catch {
          message.retry({ delaySeconds: 60 });
        }
      }
    },
    async scheduled(_event: ScheduledController, env: Bindings) {
      const { results } = await env.FORMS_DB.prepare(
        `
        SELECT s.id, j.key AS 'index' FROM zaplytic_submissions s,json_each(s.notifications) j
        WHERE s.site_id=? AND (instr(s.notifications, '"state":"pending"') OR instr(s.notifications, '"state":"retry"')) AND s.created_at<unixepoch()-600
        AND (json_extract(j.value,'$.state')='pending' OR
          (json_extract(j.value,'$.state')='retry' AND json_extract(j.value,'$.history[#-1].at')<1000*(unixepoch()-600)))
        ORDER BY s.created_at LIMIT 100
      `,
      )
        .bind(site)
        .all<Job>();
      if (results.length)
        await env.FORMS_QUEUE.sendBatch(results.map((body) => ({ body })));
    },
  };
}
