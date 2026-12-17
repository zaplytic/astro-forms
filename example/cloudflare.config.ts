export default {
  worker: {
    name: 'travel-forms-example',
    entrypoint: './worker.js',
    compatibilityDate: '2026-10-01',
    compatibilityFlags: ['nodejs_compat'],
    env: {
      FORMS_DB: {
        type: 'd1',
        name: 'zaplytic-forms',
        id: '00000000-0000-4000-8000-000000000001',
      },
      FORMS_QUEUE: { type: 'queue', name: 'travel-alerts' },
      TURNSTILE_SECRET_KEY: { type: 'secret' },
      WHATSAPP_ACCESS_TOKEN: { type: 'secret' },
      WHATSAPP_GRAPH_VERSION: { type: 'text', value: 'v25.0' },
      WHATSAPP_PHONE_NUMBER_ID: { type: 'text', value: '0000000000' },
    },
    triggers: [
      { type: 'queue', name: 'travel-alerts', maxBatchSize: 5, maxRetries: 6 },
      { type: 'scheduled', schedule: '*/15 * * * *' },
    ],
  },
}
