/**
 * S36-T05 fault proxy, http://localhost:8787. /anthropic/* answers 529 overloaded during its window and forwards
 * to the Anthropic API otherwise; /zoho/* answers 429 (Retry-After 60, Zoho code 1070) during its window and
 * forwards to ZOHO_DRILL_UPSTREAM otherwise. Windows are set by POST /_control { target, minutes }. Logs one line
 * per request (method, path, status, ms) — never headers or bodies. Local only.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { assertNonProduction } from './assert-non-production'

assertNonProduction()
const PORT = Number(process.env.DRILL_PROXY_PORT ?? 8787)
const UPSTREAM = {
  anthropic: 'https://api.anthropic.com',
  zoho: process.env.ZOHO_DRILL_UPSTREAM ?? 'https://www.zohoapis.com',
}
const until: Record<'anthropic' | 'zoho', number> = { anthropic: 0, zoho: 0 }

const body = (req: IncomingMessage) =>
  new Promise<Buffer>((resolve) => {
    const parts: Buffer[] = []
    req.on('data', (c: Buffer) => parts.push(c))
    req.on('end', () => resolve(Buffer.concat(parts)))
  })

async function handle(req: IncomingMessage, res: ServerResponse) {
  const t0 = Date.now()
  const url = req.url ?? '/'
  const done = (status: number) =>
    console.log(`${req.method} ${url.split('?')[0]} ${status} ${Date.now() - t0}ms`)
  if (url === '/_control' && req.method === 'POST') {
    const c = JSON.parse((await body(req)).toString() || '{}') as {
      target?: 'anthropic' | 'zoho'
      minutes?: number
    }
    if (c.target !== 'anthropic' && c.target !== 'zoho') {
      res.writeHead(400).end()
      return done(400)
    }
    until[c.target] = Date.now() + Math.max(0, Number(c.minutes ?? 0)) * 60_000
    res
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ until: new Date(until[c.target]) }))
    return done(200)
  }
  const target = url.startsWith('/anthropic/')
    ? 'anthropic'
    : url.startsWith('/zoho/')
      ? 'zoho'
      : null
  if (!target) {
    res.writeHead(404).end()
    return done(404)
  }
  if (Date.now() < until[target]) {
    if (target === 'anthropic') {
      res.writeHead(529, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          type: 'error',
          error: { type: 'overloaded_error', message: 'Overloaded' },
        })
      )
      return done(529)
    }
    res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '60' })
    res.end(JSON.stringify({ code: 1070, message: 'Too many requests. Try after some time.' }))
    return done(429)
  }
  const path = url.slice(target.length + 1)
  const headers = Object.fromEntries(
    Object.entries(req.headers).filter(
      ([k]) => !['host', 'connection', 'content-length'].includes(k)
    ) as Array<[string, string]>
  )
  const up = await fetch(`${UPSTREAM[target]}${path}`, {
    method: req.method,
    headers,
    ...(req.method === 'GET' || req.method === 'HEAD' ? {} : { body: await body(req) }),
  })
  res.writeHead(
    up.status,
    Object.fromEntries([...up.headers].filter(([k]) => k !== 'content-encoding'))
  )
  res.end(Buffer.from(await up.arrayBuffer()))
  done(up.status)
}

createServer((req, res) => {
  handle(req, res).catch(() => {
    res.writeHead(502).end()
  })
}).listen(PORT, '127.0.0.1', () => console.log(`fault proxy on http://localhost:${PORT}`))
