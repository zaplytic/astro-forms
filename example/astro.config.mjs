import { defineConfig } from 'astro/config'
import cloudflare from '@astrojs/cloudflare'
import forms from '@zaplytic/astro-forms'
import { siteId, siteKey } from './site.js'

export default defineConfig({
  adapter: cloudflare(),
  integrations: [
    forms({
      siteId,
      turnstile: { siteKey },
      fields: {
        name: { required: true, maxLength: 80 },
        phone: { required: true },
        email: {},
        message: { maxLength: 500 },
        destination: { required: true, maxLength: 100 },
        travel_date: { type: 'date' },
      },
      whatsapp: {
        recipients: ['12025550123'],
        template: 'travel_enquiry',
        language: 'en_US',
        body: ['name', 'phone', 'destination', 'travel_date'],
      },
      successRedirect: '/thanks/',
      forms: {
        callback: { fields: { phone: { required: true } } },
      },
    }),
  ],
})
