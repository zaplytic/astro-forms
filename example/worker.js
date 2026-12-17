import astro from '@astrojs/cloudflare/entrypoints/server'
import { handlers } from '@zaplytic/astro-forms/worker'
import { siteId } from './site.js'

export default { ...astro, ...handlers(siteId) }
