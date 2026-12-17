import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { definitions, validate } from "../dist/services/validation.js";
import { parse, verify } from "../dist/services/request.js";
import { save } from "../dist/services/storage.js";
import { handlers } from "../dist/runtime/worker.js";

const form = {
  fields: {
    name: { required: true, maxLength: 20 },
    phone: { required: true },
    email: {},
    destination: { choices: ["Malaysia"] },
    travel_date: { type: "date" },
  },
  whatsapp: {
    recipients: ["12025550123", "12025550124"],
    template: "enquiry",
    language: "en_US",
    body: ["name", "destination"],
  },
};
const options = { siteId: "travel", turnstile: { siteKey: "public" }, ...form };
const data = { name: "A", phone: "0123456789", destination: "Malaysia" };
test("default and named forms, configuration guards", () => {
  const forms = definitions({ ...options, forms: { other: form } });
  assert.deepEqual(Object.keys(forms).sort(), ["default", "other"]);
  for (const successRedirect of ["https://bad", "//bad", "/\\evil", "/\nbad"])
    assert.throws(() => definitions({ ...options, successRedirect }));
  assert.throws(() =>
    definitions({
      ...options,
      whatsapp: { ...form.whatsapp, body: ["unknown"] },
    }),
  );
});
test("normalizes strings, validates calendar dates and rejects extra or duplicate fields", () => {
  const input = new URLSearchParams({
    ...data,
    name: "  A  ",
    travel_date: "2028-02-29",
  });
  assert.equal(validate(form, input).data.name, "A");
  assert.deepEqual(Object.keys(validate(form, input).errors), []);
  for (const [key, value] of Object.entries({
    phone: "abc",
    email: "x@",
    name: " ",
    destination: "unknown",
    travel_date: "2027-02-29",
    recipients: "123",
  })) {
    const result = validate(
      form,
      new URLSearchParams({ ...data, [key]: value }),
    );
    assert.ok(result.errors[key] || result.errors._form);
  }
  input.append("phone", "1234567");
  assert.ok(validate(form, input).errors._form);
});
test("origin, streamed body limit, multipart and JSON", async () => {
  const url = "https://test.example";
  const send = (body, origin = url, type) =>
    parse(
      new Request(url, {
        method: "POST",
        body,
        headers: { origin, ...(type && { "content-type": type }) },
      }),
    );
  await assert.rejects(send("{}", "https://foreign.example"), { status: 403 });
  await assert.rejects(send("x".repeat(16385), url, "application/json"), {
    status: 413,
  });
  await assert.rejects(send('{"a":[]}', url, "application/json"), {
    status: 400,
  });
  assert.equal(
    (await send('{"a":"ok"}', url, "application/json")).get("a"),
    "ok",
  );
  const fd = new FormData();
  fd.append("a", "ok");
  assert.equal((await send(fd)).get("a"), "ok");
  fd.append("file", new Blob(["a"]));
  await assert.rejects(send(fd), { status: 400 });
});
test("Turnstile requires hostname and form action", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ success: true, hostname: "good", action: "a" }),
  );
  assert.equal(await verify("secret", "token", "good", "a"), true);
  assert.equal(await verify("secret", "token", "foreign", "a"), false);
  assert.equal(await verify("secret", "token", "good", "b"), false);
});

function setup(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(readFileSync("migrations/0001_forms.sql", "utf8"));
  const jobs = [];
  const env = {
    WHATSAPP_ACCESS_TOKEN: "secret",
    WHATSAPP_PHONE_NUMBER_ID: "123",
    WHATSAPP_GRAPH_VERSION: "v25.0",
    FORMS_QUEUE: {
      sendBatch: async (batch) => jobs.push(...batch.map((m) => m.body)),
    },
    FORMS_DB: {
      prepare(sql) {
        const statement = db.prepare(sql);
        statement.setAllowBareNamedParameters(true);
        return {
          bind(...values) {
            const args = sql.includes("?1")
              ? [Object.fromEntries(values.map((v, i) => ["?" + (i + 1), v]))]
              : values;
            return {
              run: async () => ({ meta: statement.run(...args) }),
              first: async () => statement.get(...args),
              all: async () => ({ results: statement.all(...args) }),
            };
          },
        };
      },
    },
  };
  async function consume(body, site = "travel") {
    let result;
    await handlers(site).queue(
      {
        messages: [
          {
            body,
            ack() {
              result = "ack";
            },
            retry({ delaySeconds }) {
              result = delaySeconds;
            },
          },
        ],
      },
      env,
    );
    return result;
  }
  const alerts = () =>
    JSON.parse(
      db.prepare("SELECT notifications FROM zaplytic_submissions").get()
        .notifications,
    );
  return { db, jobs, env, consume, alerts };
}
test("atomic per-recipient claims, duplicate jobs and site scope", async (t) => {
  t.mock.method(Date, "now", () => 1800000000000);
  const { env, jobs, consume, alerts } = setup(t);
  const mock = t.mock.method(globalThis, "fetch", async (_, init) => {
    const payload = JSON.parse(init.body);
    assert.equal(payload.template.components[0].parameters[1].text, "Malaysia");
    return Response.json({ messages: [{ id: "wamid" }] });
  });
  await save(env, "travel", "default", form, data);
  await save(env, "travel", "default", form, data);
  assert.equal(jobs.length, 2);
  assert.deepEqual(Object.keys(jobs[0]).sort(), ["id", "index"]);
  await consume(jobs[0], "school");
  assert.equal(mock.mock.callCount(), 0);
  await Promise.all([consume(jobs[0]), consume(jobs[0])]);
  assert.deepEqual(
    alerts().map((a) => a.state),
    ["accepted", "pending"],
  );
  assert.equal(mock.mock.callCount(), 1);
});
test("retry backoff and exhaustion, permanent rejection", async (t) => {
  const { env, jobs, consume, alerts } = setup(t);
  let status = 429;
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { code: status } }, { status }),
  );
  await save(env, "travel", "default", form, data);
  for (const delay of [30, 60, 120, 240, "ack"])
    assert.equal(await consume(jobs[0]), delay);
  status = 400;
  assert.equal(await consume(jobs[1]), "ack");
  assert.deepEqual(
    alerts().map((a) => [a.state, a.history.length]),
    [
      ["failed", 5],
      ["failed", 1],
    ],
  );
});
test("queue failure leaves recoverable jobs and ambiguous delivery is held", async (t) => {
  const { env, db, jobs, consume, alerts } = setup(t);
  t.mock.method(console, "error", () => {});
  const send = t.mock.method(env.FORMS_QUEUE, "sendBatch", async () => {
    throw Error();
  });
  await save(env, "travel", "default", form, data);
  send.mock.restore();
  db.exec("UPDATE zaplytic_submissions SET created_at=0");
  await handlers("travel").scheduled({}, env);
  assert.equal(jobs.length, 2);
  const mock = t.mock.method(globalThis, "fetch", async () => {
    throw Error();
  });
  await consume(jobs[0]);
  await consume(jobs[0]);
  assert.equal(alerts()[0].state, "unknown");
  assert.equal(mock.mock.callCount(), 1);
});
