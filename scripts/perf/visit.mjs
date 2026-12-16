/**
 * Measure what a visitor downloads when they open an article and scroll to the end.
 *
 *   node scripts/perf/visit.mjs --after <deployment URL> [--runs 5] [--out .migration/perf]
 *   For a protected preview: vercel env run -- node scripts/perf/visit.mjs --after <preview URL>
 *
 * Lighthouse never touches the page, and the Legacy Site holds back most scripts and images until someone does, so
 * Lighthouse's download sizes leave them out. Each run uses a new browser profile with an empty cache.
 * The preview token is added per request, only to the preview's own origin.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const arg = (name, fallback) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : fallback)
const SITES = { before: arg('before', 'https://ultimateqa.com'), after: new URL(arg('after')).origin }
const RUNS = Number(arg('runs', 5))
const OUT = path.resolve(arg('out', '.migration/perf'))
const PAGES = (arg('pages') ?? 'daily-time-savings,appium-with-java-ai-case-study,build-an-ai-system-that-reviews-your-code-yes-really,interacting-with-web-elements,unveiling-thumbnail-wizard').split(',')
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const token = SITES.after.endsWith('.vercel.app') ? process.env.VERCEL_OIDC_TOKEN : undefined
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const PORT = 9341

async function visit(url) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'visit-'))
  const chrome = spawn(CHROME, ['--headless=new', '--no-first-run', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' })
  const exited = new Promise((r) => chrome.once('exit', r))
  try {
    let tab
    for (let i = 0; !tab; i++) {
      tab = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json()).catch(() => undefined)
      if (!tab && i > 40) throw new Error('Chrome did not start')
      if (!tab) await sleep(250)
    }
    const ws = new WebSocket(tab.webSocketDebuggerUrl)
    await new Promise((r) => (ws.onopen = r))
    const pending = new Map()
    const seen = new Map()
    let id = 0, last = Date.now(), loaded = false, status
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      pending.set(++id, { resolve, reject })
      ws.send(JSON.stringify({ id, method, params }))
    })
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data)
      if (m.id) {
        const p = pending.get(m.id)
        pending.delete(m.id)
        return m.error ? p?.reject(new Error(m.error.message)) : p?.resolve(m.result)
      }
      const p = m.params
      if (m.method === 'Page.loadEventFired') loaded = true
      if (m.method === 'Fetch.requestPaused') {
        const headers = Object.entries(p.request.headers).map(([name, value]) => ({ name, value }))
        headers.push({ name: 'x-vercel-trusted-oidc-idp-token', value: token })
        send('Fetch.continueRequest', { requestId: p.requestId, headers }).catch(() => undefined)
      }
      if (m.method === 'Network.responseReceived') {
        last = Date.now()
        if (p.type === 'Document' && p.response.url === url) status = p.response.status
        if (/^https?:/.test(p.response.url)) seen.set(p.requestId, { type: p.type, host: new URL(p.response.url).host, bytes: 0 })
      }
      if (m.method === 'Network.loadingFinished') {
        last = Date.now()
        if (seen.has(p.requestId)) seen.get(p.requestId).bytes = p.encodedDataLength
      }
    }
    const quiet = async () => {
      const start = Date.now()
      while ((!loaded || Date.now() - last < 2500) && Date.now() - start < 40_000) await sleep(200)
    }
    const total = () => {
      const all = [...seen.values()]
      const sum = (type) => all.filter((r) => !type || r.type === type).reduce((n, r) => n + r.bytes, 0)
      return { bytes: sum(), js: sum('Script'), css: sum('Stylesheet'), images: sum('Image'), fonts: sum('Font'), requests: all.length, hosts: new Set(all.map((r) => r.host)).size }
    }
    await send('Network.enable')
    await send('Page.enable')
    await send('Emulation.setDeviceMetricsOverride', { width: 412, height: 823, deviceScaleFactor: 1.75, mobile: true })
    if (token && new URL(url).origin === SITES.after) {
      await send('Network.setBlockedURLs', { urls: ['*://vercel.live/*'] }) // Vercel's preview toolbar
      await send('Fetch.enable', { patterns: [{ urlPattern: `${SITES.after}/*` }] })
    }
    await send('Page.navigate', { url })
    await quiet()
    if (status !== 200) throw new Error(`${url} answered ${status}`)
    const initial = total()
    const wheel = (deltaY) => send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 200, y: 400, deltaX: 0, deltaY })
    await wheel(50) // first touch: lets held-back scripts start before the page is scrolled through
    await sleep(500)
    await quiet()
    for (let i = 0; i < 80; i++) {
      await wheel(600)
      await sleep(150)
      const { result } = await send('Runtime.evaluate', { expression: 'scrollY + innerHeight >= document.documentElement.scrollHeight - 5' })
      if (result.value) break
    }
    await sleep(500)
    await quiet()
    const hosts = {}
    for (const r of seen.values()) hosts[r.host] = (hosts[r.host] ?? 0) + r.bytes
    ws.close()
    return { initial, full: total(), byHost: hosts }
  } finally {
    chrome.kill()
    await exited
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
  }
}

const rows = []
for (const page of PAGES) {
  for (let run = 0; run < RUNS; run++)
    for (const [site, base] of run % 2 ? Object.entries(SITES).reverse() : Object.entries(SITES)) {
      const url = `${base}/${page}/`
      const result = await visit(url).catch((e) => (console.warn(`retry: ${e.message}`), visit(url)))
      rows.push({ page, site, run, ...result })
    }
  const of = (site) => rows.filter((r) => r.page === page && r.site === site).map((r) => `${Math.round(r.initial.bytes / 1024)}→${Math.round(r.full.bytes / 1024)}`).join(' ')
  console.log(`${page} KB: before ${of('before')} | after ${of('after')}`)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'visits.json'), JSON.stringify({ measuredAt: new Date().toISOString(), runs: RUNS, rows }, null, 1))
}
