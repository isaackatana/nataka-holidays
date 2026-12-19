// Lets the existing Vercel-style handlers (api/*.js, written as
// `export default async function handler(req, res)`) run unchanged on
// Cloudflare Workers. It builds the small subset of Node's req/res that
// those handlers use, then turns what they wrote into a normal Response.

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
}

async function readBody(request) {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined
  const text = await request.text()
  if (!text) return undefined
  const type = request.headers.get('content-type') || ''
  // Same as Vercel: JSON bodies arrive parsed, anything else as a string.
  if (type.includes('json')) {
    try {
      return JSON.parse(text)
    } catch {
      return undefined
    }
  }
  return text
}

function readQuery(url, overrides) {
  const query = {}
  for (const [key, value] of url.searchParams) {
    if (key in query) query[key] = [].concat(query[key], value)
    else query[key] = value
  }
  return { ...query, ...overrides }
}

/**
 * Runs one handler and returns a Response.
 * `queryOverrides` replaces/adds query values (used by the prerender rewrite).
 */
export async function runHandler(handler, request, queryOverrides = {}) {
  const url = new URL(request.url)
  const headers = {}
  for (const [k, v] of request.headers) headers[k.toLowerCase()] = v

  const req = {
    method: request.method,
    url: url.pathname + url.search,
    headers,
    query: readQuery(url, queryOverrides),
    body: await readBody(request),
  }

  const out = { status: 200, headers: new Headers(SECURITY_HEADERS), body: null, ended: false }
  const res = {
    setHeader(name, value) {
      out.headers.set(name, String(value))
      return res
    },
    getHeader: (name) => out.headers.get(name) ?? undefined,
    status(code) {
      out.status = code
      return res
    },
    json(data) {
      if (!out.headers.has('content-type')) out.headers.set('Content-Type', 'application/json; charset=utf-8')
      out.body = JSON.stringify(data)
      out.ended = true
      return res
    },
    send(data) {
      if (data !== null && typeof data === 'object' && !(data instanceof ArrayBuffer) && !ArrayBuffer.isView(data)) {
        return res.json(data)
      }
      out.body = data ?? null
      out.ended = true
      return res
    },
    end(data) {
      if (data !== undefined) out.body = data
      out.ended = true
      return res
    },
  }

  try {
    await handler(req, res)
  } catch (err) {
    console.error('[worker] handler crashed:', url.pathname, err)
    return new Response(JSON.stringify({ error: 'Server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }

  if (!out.ended) {
    console.error('[worker] handler finished without a response:', url.pathname)
    return new Response(JSON.stringify({ error: 'No response' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    })
  }
  const noBody = request.method === 'HEAD' || out.status === 204 || out.status === 304
  return new Response(noBody ? null : out.body, { status: out.status, headers: out.headers })
}
