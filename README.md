# @zaplytic/astro-forms

An Astro integration for same-origin forms on Cloudflare Workers. Each website handles its own submissions. Sites can share one D1 database. Give each site a unique ID, its own Turnstile widget and its own Queue consumed by the same Worker that serves Astro.

## Try the example

Use Node 26 and npm 11 as tested here. From a checkout run

```sh
npm ci
npm test
npm pack
cd example
npm install ../zaplytic-astro-forms-0.1.0.tgz
npm test
```

The root tests use Node SQLite and mocked fetch. The example builds Astro and exercises the packaged route, D1 and queue in Miniflare. All outbound requests in the smoke test are mocked. It needs no credentials. The prerenderer may warn about absent secrets.

## Install in a client site

Use Astro 7.5+, the Astro 7 Cloudflare adapter and the Cloudflare CLI. Pin a reviewed Git commit accessible to your developer and CI SSH identities. Replace COMMIT with its full hash.

```sh
npm install astro@^7.5.0 @astrojs/cloudflare@^15
npm install -D cf@^1
npm install 'git+ssh://git@github.com/zaplytic/astro-forms.git#COMMIT'
```

Substitute your actual private repository URL. The Git dependency builds declarations and JavaScript in `prepare`. Permit this script for the trusted dependency in npm environments with script restrictions. Alternatively run `npm ci && npm pack` in a checkout and install the tarball. The package has no runtime dependencies beyond its Astro peer.

### Astro configuration

In `astro.config.mjs` use the public widget site key. Share the same siteId constant with the Worker entrypoint.

```js
import { defineConfig } from 'astro/config'
import cloudflare from '@astrojs/cloudflare'
import forms from '@zaplytic/astro-forms'
import { siteId, siteKey } from './site.js'

export default defineConfig({
  adapter: cloudflare(),
  integrations: [forms({
    siteId,
    turnstile: { siteKey },
    fields: {
      name: { required: true, maxLength: 80 },
      phone: { required: true },
      email: {},
      message: { maxLength: 500 },
      destination: { type: 'text', required: true, maxLength: 100 },
      travel_date: { type: 'date' }
    },
    whatsapp: {
      recipients: ['12025550123'],
      template: 'travel_enquiry',
      language: 'en_US',
      body: ['name', 'phone', 'destination', 'travel_date']
    },
    successRedirect: '/thanks/',
    forms: {
      callback: { fields: { phone: { required: true } } }
    }
  })]
})
```

`site.js` exports `const siteId = 'travel-agency'` and `const siteKey = 'YOUR_PUBLIC_KEY'`. Never import credentials into Astro config. Use the exported `Options` or `FormDefinition` types for separately defined objects.

Top-level fields define POST `/api/forms/default`. Named forms use `/api/forms/<name>`. You can also supply only named forms. Each definition has independent fields, optional WhatsApp settings and an optional same-site path to redirect to after storage. The callback example stores data only. Set Astro's base path on custom actions if applicable. Use default trailing slash handling.

IDs start with a letter and contain letters, numbers, underscores or hyphens. Form IDs allow up to 32 characters, site and field IDs up to 64. Field rules support `required`, `minLength`, `maxLength` (default 1024), `choices` (exact strings), and types `text`, `phone`, `email`, `date` (YYYY-MM-DD) and `number` (decimal string). Phone and email are inferred by name. Phone validation checks basic syntax and 7–15 digits, without proving ownership. Other fields default to text. Values are trimmed and Unicode-normalized. Control characters, files, unexpected keys and repeated form entries are rejected. Keep output escaping enabled when rendering stored text.

### HTML and JavaScript

The optional components have no styles or hydration dependencies. Form renders its slot, the widget and a submit button. Override the button with `slot="submit"`. Use one widget script per page when composing several forms manually.

```astro
---
import Form from '@zaplytic/astro-forms/Form.astro'
---
<Form form="callback">
  <label>Phone <input name="phone" type="tel" required /></label>
</Form>
```

Your own markup can use `<Turnstile form="callback" />` from `@zaplytic/astro-forms/Turnstile.astro` or use Cloudflare directly.

```html
<form method="post" action="/api/forms/callback">
  <label>Phone <input name="phone" type="tel" required></label>
  <div class="cf-turnstile" data-sitekey="YOUR_PUBLIC_KEY" data-action="callback"></div>
  <button>Call me</button>
  <output aria-live="polite"></output>
</form>
<script async defer src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>
```

The widget must set the form ID as its action, including `default`. Browser POSTs require the same Origin. The Worker checks token success, hostname and action with [Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/). It accepts URL-encoded data, multipart text or a flat JSON object of strings including `cf-turnstile-response`. The whole body is capped at 16 KiB. Add a Cloudflare rate limiting rule on POSTs to the form path for public deployments. Restrict widget hostnames to the site.

For asynchronous submission add this script after the HTML form.

```js
const form = document.querySelector('form')
form.addEventListener('submit', async event => {
  event.preventDefault()
  const output = form.querySelector('output')
  const button = form.querySelector('button')
  button.disabled = true
  try {
    const response = await fetch(form.action, {
      method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' }
    })
    const { message, errors } = await response.json()
    output.textContent = [message, ...Object.entries(errors ?? {}).map(([k,v]) => k + ' – ' + v)].join(' ')
    if (response.ok) form.reset()
  } catch {
    output.textContent = 'Could not confirm submission.'
  } finally {
    window.turnstile?.reset()
    button.disabled = false
  }
})
```

Success returns 200 or a 303 redirect for HTML. Errors use plain text or JSON `{ok:false,message,errors?}`. Expect 400 malformed data, 403 origin or challenge, 404 unknown form, 413 size, 415 format, 422 field errors and 503 unavailable service. Reset the single-use challenge before retrying. Success confirms storage only.

### Worker and resources

Use a custom `worker.js` at the site root. This keeps Astro's fetch handler and adds queue and scheduled event handlers to that Worker.

```js
import astro from '@astrojs/cloudflare/entrypoints/server'
import { handlers } from '@zaplytic/astro-forms/worker'
import { siteId } from './site.js'
export default { ...astro, ...handlers(siteId) }
```

For TypeScript Worker projects include Cloudflare Workers types. If you already handle scheduled events or other queues, dispatch the appropriate events to these handlers in your own entrypoint.

Copy the example's `cloudflare.config.ts` into the site. Adapter 15 reads this file. Its Worker entrypoint, binding names and triggers must match the following.

| Name | Configuration |
| --- | --- |
| FORMS_DB | D1 binding to the shared database ID |
| FORMS_QUEUE | Producer for this site's queue. Configure a queue trigger for the same name with at least four retries |
| TURNSTILE_SECRET_KEY | Worker secret matching the public site key |
| WHATSAPP_ACCESS_TOKEN | Worker secret with whatsapp_business_messaging permission |
| WHATSAPP_PHONE_NUMBER_ID | Text binding for the Meta sender phone number ID |
| WHATSAPP_GRAPH_VERSION | Text binding for a supported Graph API version including v, for example v25.0 |
| Scheduled trigger | Every 15 minutes for missed queue writes |

For storage-only sites omit WhatsApp bindings and queue resources and use Astro's default entrypoint without the handlers. The adapter may provision its own KV and Images bindings.

### Local development

In the example directory apply migrations to the local simulator. The UUID below matches the example placeholder. Use the configured ID if changed.

```sh
npx cf d1 migrations apply 00000000-0000-4000-8000-000000000001 --local --dir node_modules/@zaplytic/astro-forms/migrations
npm run dev
```

Put local secrets in ignored `.dev.vars` next to the Cloudflare config. Use a dedicated development widget restricted to a development hostname for browser tests. Replace the public test key in site.js. [Dummy Turnstile keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) can render a widget but cannot reliably test strict hostname and action checks. For safe local storage tests omit the whatsapp block or use a dummy WhatsApp token and expect a failed notification. Local Worker fetches can reach real providers. Never use production credentials for smoke tests.

### Deployment checklist

1. Authenticate the cf CLI for the correct Cloudflare account. Create a D1 database once and a Queue for each website in the dashboard. Set the real D1 name and UUID, unique Worker name, Queue names, sender ID and Graph version in the Worker config. Configure the production Turnstile widget and replace example recipients and templates.
2. Apply migrations once per shared database from an authorized environment. The CLI maintains its own migration ledger. Use a separate ledger if that database already has unrelated migration files.
3. Build and deploy with a protected dotenv secrets file **outside the repository** containing TURNSTILE_SECRET_KEY and WHATSAPP_ACCESS_TOKEN. Use CI secret storage and restrict file permissions. The following commands change remote resources and are for an approved release only.

```sh
npx cf d1 migrations apply "$DATABASE_ID" --dir node_modules/@zaplytic/astro-forms/migrations
npm run build
npx cf deploy --prebuilt --secrets-file "$PRIVATE_SECRETS_FILE"
```

Verify domain routing, queue and cron triggers and a consented test submission. Monitor queue backlog and failures. Keep Astro and its toolchain patched. The tested example lockfile has moderate npm advisories through Astro's SVG optimizer and css-what. Avoid processing untrusted SVGs at build time.

### Data and delivery

The single application table `zaplytic_submissions` stores site_id, form_id, timestamps, UUID, dedupe key, name, phone, email and message. Blank optional contact fields become NULL. Other nonempty fields go into JSON-checked TEXT `metadata`. For travel this can be `{"destination":"Malaysia","travel_date":"2027-02-15"}`. School sites can declare `student_class`, furniture sites `product_type` and `budget`. No per-site migration is needed. All values stay strings.

**A D1 binding grants database-wide access.** Site IDs scope normal operations but cannot isolate malicious Worker code. Only share a database across sites under common trusted control. Limit operator access, choose a retention period, remove old records according to client policy and disclose processing by Cloudflare and Meta. Never request sensitive fields unnecessarily.

The insert atomically includes a JSON notifications array with one snapshot of the recipient, approved template, language and field mapping per recipient. Identical normalized values within the same two-minute UTC bucket are deduplicated per site and form. Boundary crossings can repeat a submission. Each queue job carries only the UUID and recipient index. A conditional D1 update claims each send before making the Meta request.

Use up to ten distinct international recipient numbers with country code and digits only. Obtain and record [opt-in from every recipient](https://business.whatsapp.com/policy), including staff, and honor opt-outs. Visitors cannot choose destinations. Review pending snapshots if a recipient withdraws consent. Use an [approved template](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview) with the exact language and positional text body parameters. For example, approve wording such as “New enquiry from {{1}} at {{2}} for {{3}} on {{4}}.” The configured body maps these positions in order. Blank values become a plain hyphen and whitespace is collapsed. Respect the approved message length. Headers with variables, media, named parameters and dynamic buttons are outside this API. Meta decides [template categories](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-categorization). Internal enquiry alerts may be classified as marketing or rejected. Confirm eligibility and pricing before launch.

### Recovery and retries

[Queues](https://developers.cloudflare.com/queues/configuration/batching-retries/) retries explicit transient failures such as 429 and 5xx after 30, 60, 120 and 240 seconds. After five attempts or a permanent rejection the item becomes failed. Cron requeues up to 100 pending or retry items older than ten minutes per run. An accepted message ID confirms Meta acceptance only. This package has no delivery webhook. Network uncertainty becomes unknown. A crash after claiming can leave sending. Review these manually with Meta before resending because exactly-once external delivery cannot be guaranteed.

Inspect failures in the D1 console without selecting contact fields.

```sql
SELECT s.id, j.key AS recipient_index, j.value ->> '$.state' AS state,
       j.value -> '$.history' AS attempts
FROM zaplytic_submissions AS s, json_each(s.notifications) AS j
WHERE s.site_id='travel-agency' AND j.value ->> '$.state' IN ('failed','unknown','sending');
```

After correcting the issue and verifying the saved template and recipient, requeue a confirmed failed recipient by UUID and zero-based index. This preserves history and grants one further attempt if the retry budget was exhausted. Cron will pick it up. Changes to Astro config only affect future rows.

```sql
UPDATE zaplytic_submissions
SET notifications=json_set(notifications,'$[0].state','pending')
WHERE site_id='travel-agency' AND id='REPLACE_UUID'
  AND json_extract(notifications,'$[0].state')='failed';
```

For unknown or stale sending, only change the final state guard after independently confirming no delivery and no active send. Never reset accepted recipients.
