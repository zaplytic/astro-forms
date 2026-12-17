import { Response, Miniflare, convertV4MiniflareOptions } from 'miniflare'
import assert from 'node:assert/strict'
import { readFileSync, globSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

const root = '.cloudflare/output/v1/workers/default/'
const html = readFileSync(root + 'assets/index.html', 'utf8')
assert.match(html, /action="\/api\/forms\/default"/)
assert.match(html, /data-sitekey="1x00000000000000000000AA"/)
assert.doesNotMatch(html, /12025550123|travel_enquiry/)
let sent = 0
const mf = new Miniflare(
  convertV4MiniflareOptions({
    modules: [
      'entry.mjs',
      ...globSync('**/*.mjs', { cwd: root + 'bundle', exclude: ['entry.mjs'] }),
    ].map((path) => ({ type: 'ESModule', path: root + 'bundle/' + path })),
    modulesRoot: root + 'bundle',
    compatibilityDate: '2026-10-01',
    compatibilityFlags: ['nodejs_compat'],
    d1Databases: ['FORMS_DB'],
    queueProducers: { FORMS_QUEUE: 'travel-alerts' },
    queueConsumers: {
      'travel-alerts': { maxBatchSize: 1, maxBatchTimeout: 1 },
    },
    bindings: {
      TURNSTILE_SECRET_KEY: 'test',
      WHATSAPP_ACCESS_TOKEN: 'test',
      WHATSAPP_PHONE_NUMBER_ID: '123',
      WHATSAPP_GRAPH_VERSION: 'v25.0',
    },
    outboundService: async (request) => {
      if (request.url.includes('siteverify'))
        return Response.json({
          success: true,
          hostname: 'example.org',
          action: 'default',
        })
      assert.match(request.url, /^https:\/\/graph.facebook.com\//)
      const payload = await request.json()
      assert.equal(payload.to, '12025550123')
      assert.equal(
        payload.template.components[0].parameters[2].text,
        'Malaysia',
      )
      sent++
      return Response.json({ messages: [{ id: 'wamid.test' }] })
    },
  }),
)
try {
  const db = await mf.getD1Database('FORMS_DB')
  for (const sql of readFileSync(
    'node_modules/@zaplytic/astro-forms/migrations/0001_forms.sql',
    'utf8',
  ).split(';'))
    if (sql.trim()) await db.prepare(sql).run()
  const origin = 'https://example.org'
  const submit = (data, accept = 'application/json') =>
    mf.dispatchFetch(origin + '/api/forms/default', {
      method: 'POST',
      headers: { origin, accept },
      body: new URLSearchParams(data),
      redirect: 'manual',
    })
  assert.equal((await submit({})).status, 422)
  const values = {
    name: 'A',
    phone: '+12025550112',
    destination: 'Malaysia',
    travel_date: '2027-02-15',
    'cf-turnstile-response': 'dummy',
  }
  const response = await submit(values, 'text/html')
  assert.equal(response.status, 303, await response.text())
  assert.equal(response.headers.get('location'), '/thanks/')
  assert.equal((await submit(values)).status, 200)
  for (let i = 0; i < 50; i++) {
    const row = await db
      .prepare(
        'SELECT metadata,notifications,count(*) AS total FROM zaplytic_submissions',
      )
      .first()
    assert.equal(row.total, 1)
    assert.deepEqual(JSON.parse(row.metadata), {
      destination: 'Malaysia',
      travel_date: '2027-02-15',
    })
    if (JSON.parse(row.notifications)[0].state === 'accepted') break
    if (i === 49) assert.fail('Queue did not finish')
    await sleep(100)
  }
  assert.equal(sent, 1)
  console.log('Worker, D1, queue and mocked providers passed')
} finally {
  await mf.dispose()
}
