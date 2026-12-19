// Nataka Holidays on Cloudflare: one Worker that
//   1. serves the built site (dist/) as static assets with SPA fallback,
//   2. runs the /api/* routes (M-Pesa, emails, notifications),
//   3. serves link-preview HTML to social crawlers (replaces the vercel.json rewrites),
//   4. runs the daily reminder job (replaces the Vercel cron).
import { runHandler } from './adapter.js'
import payRequest from '../api/pay-request.js'
import payCallback from '../api/pay-callback.js'
import shopPay from '../api/shop-pay.js'
import experiencePay from '../api/experience-pay.js'
import notify from '../api/notify.js'
import notifyExperience from '../api/notify-experience.js'
import prerender from '../api/prerender.js'
import sendReminders from '../api/send-reminders.js'

const API = {
  '/api/pay-request': payRequest,
  '/api/pay-callback': payCallback,
  '/api/shop-pay': shopPay,
  '/api/experience-pay': experiencePay,
  '/api/notify': notify,
  '/api/notify-experience': notifyExperience,
  '/api/prerender': prerender,
  '/api/send-reminders': sendReminders,
}

// Same crawler list as the old vercel.json.
const CRAWLER_RE =
  /facebookexternalhit|Facebot|Twitterbot|WhatsApp|LinkedInBot|Slackbot|TelegramBot|Discordbot|Pinterest|redditbot|SkypeUriPreview/i
const PAGES = new Set(['holiday-homes', 'experiences', 'about', 'contact', 'transport', 'packages', 'shop'])

// Crawler requests for these paths get the link-preview HTML instead of the SPA.
function prerenderQuery(pathname) {
  const path = pathname.replace(/\/+$/, '') || '/'
  if (path === '/') return { type: 'page', page: 'home' }
  const parts = path.slice(1).split('/')
  if (parts.length === 1 && PAGES.has(parts[0])) return { type: 'page', page: parts[0] }
  if (parts.length === 2 && parts[0] === 'stays') return { type: 'property', slug: decodeURIComponent(parts[1]) }
  if (parts.length === 2 && parts[0] === 'experiences') return { type: 'experience', slug: decodeURIComponent(parts[1]) }
  return null
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)

    if (url.pathname.startsWith('/api/')) {
      const handler = API[url.pathname.replace(/\/+$/, '')]
      if (!handler) {
        return new Response(JSON.stringify({ error: 'Not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        })
      }
      return runHandler(handler, request)
    }

    if (request.method === 'GET' && CRAWLER_RE.test(request.headers.get('user-agent') || '')) {
      const query = prerenderQuery(url.pathname)
      if (query) return runHandler(prerender, request, query)
    }

    // Everything else: the static site (unknown paths fall back to index.html).
    return env.ASSETS.fetch(request)
  },

  // Daily job (see "triggers" in wrangler.jsonc). Runs the same code as
  // GET /api/send-reminders, signed with CRON_SECRET.
  async scheduled(_event, env, ctx) {
    const request = new Request('https://internal.invalid/api/send-reminders', {
      headers: { authorization: `Bearer ${env.CRON_SECRET}` },
    })
    ctx.waitUntil(
      runHandler(sendReminders, request).then(async (response) => {
        console.log('[cron] send-reminders', response.status, await response.text())
      }),
    )
  },
}
