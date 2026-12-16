/**
 * Compare the same articles on the Legacy Site and on this site with Lighthouse.
 *
 *   node scripts/perf/measure.mjs --after <deployment URL> [--runs 5] [--out .migration/perf]
 *   For a protected preview: vercel env run -- node scripts/perf/measure.mjs --after <preview URL>
 *
 * Runs alternate between the two sites so network drift affects both equally, and every page is requested a few
 * times first so both caches are warm. Raw reports and summary.json go to --out.
 *
 * Lighthouse sends extra headers to every host a page contacts, and the preview token must not leave the preview.
 * So with a token: --preflight (a local build) must show no third-party requests, the toolbar script that Vercel
 * adds to previews is blocked, and any other host that answers stops the whole run.
 */
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const arg = (name, fallback) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : fallback)
const BEFORE = arg('before', 'https://ultimateqa.com')
const AFTER = new URL(arg('after')).origin
const PREFLIGHT = arg('preflight')
const RUNS = Number(arg('runs', 5))
const OUT = path.resolve(arg('out', '.migration/perf'))
const PAGES = (arg('pages') ?? 'daily-time-savings,appium-with-java-ai-case-study,build-an-ai-system-that-reviews-your-code-yes-really,interacting-with-web-elements,unveiling-thumbnail-wizard').split(',')
const token = process.env.VERCEL_OIDC_TOKEN
const LIGHTHOUSE = 'lighthouse@13.8.0'
/** Added by Vercel to previews only; visitors to the public site never load it. */
const PREVIEW_ONLY = '*://vercel.live/*'

class TokenLeak extends Error {}

fs.mkdirSync(path.join(OUT, 'raw'), { recursive: true })
const headerFile = path.join(OUT, '.headers.json')
const auth = (url) => (token && new URL(url).origin === AFTER && AFTER.endsWith('.vercel.app') ? { 'x-vercel-trusted-oidc-idp-token': token } : {})

async function lighthouse(url, device, file) {
  const headers = auth(url)
  const flags = [url, '--quiet', '--only-categories=performance', '--output=json', `--output-path=${file}`, '--chrome-flags=--headless=new --no-first-run', '--max-wait-for-load=60000']
  if (device === 'desktop') flags.push('--preset=desktop')
  if (Object.keys(headers).length) {
    fs.writeFileSync(headerFile, JSON.stringify(headers), { mode: 0o600 })
    flags.push(`--extra-headers=${headerFile}`, `--blocked-url-patterns=${PREVIEW_ONLY}`)
  }
  try {
    await run('npx', ['-y', LIGHTHOUSE, ...flags], { maxBuffer: 1e8, timeout: 180_000 })
  } finally {
    fs.rmSync(headerFile, { force: true })
  }
  const report = JSON.parse(fs.readFileSync(file, 'utf8'))
  // the settings block records the headers; never keep a token on disk
  if (report.configSettings?.extraHeaders) report.configSettings.extraHeaders = null
  fs.writeFileSync(file, JSON.stringify(report))
  if (Object.keys(headers).length) {
    const others = answered(report).filter((r) => new URL(r.url).origin !== AFTER)
    if (others.length) throw new TokenLeak(`${url} reached ${others.map((r) => r.url).join(', ')}`)
  }
  if (report.runtimeError) throw new Error(`${url}: ${report.runtimeError.message}`)
  if (new URL(report.finalDisplayedUrl).pathname !== new URL(url).pathname) throw new Error(`${url} ended at ${report.finalDisplayedUrl}`)
  return report
}

/** Requests that got a response; blocked ones are listed by Lighthouse without a status. */
const answered = (report) => (report.audits['network-requests'].details?.items ?? []).filter((r) => /^https?:/.test(r.url) && r.statusCode > 0)

function metrics(report, site) {
  const a = report.audits
  const requests = answered(report)
  const bytes = (type) => requests.filter((r) => !type || r.resourceType === type).reduce((n, r) => n + (r.transferSize || 0), 0)
  return {
    score: Math.round(report.categories.performance.score * 100),
    fcp: a['first-contentful-paint'].numericValue,
    lcp: a['largest-contentful-paint'].numericValue,
    speedIndex: a['speed-index'].numericValue,
    tbt: a['total-blocking-time'].numericValue,
    cls: a['cumulative-layout-shift'].numericValue,
    requests: requests.length,
    bytes: bytes(),
    js: bytes('Script'),
    css: bytes('Stylesheet'),
    images: bytes('Image'),
    fonts: bytes('Font'),
    hosts: new Set(requests.map((r) => new URL(r.url).host)).size,
    thirdParties: [...new Set(requests.map((r) => new URL(r.url).host))].filter((h) => h !== new URL(site).host),
  }
}

/** Time to first byte on a fresh connection, from this machine. */
async function ttfb(url) {
  const { stdout } = await run('curl', ['-s', '-o', '/dev/null', '--compressed', ...Object.entries(auth(url)).flatMap(([k, v]) => ['-H', `${k}: ${v}`]), '-w', '%{http_code} %{time_starttransfer}', url])
  const [status, seconds] = stdout.split(' ')
  if (status !== '200') throw new Error(`${url} answered ${status}`)
  return Number(seconds) * 1000
}

const rows = []
const save = () => fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ before: BEFORE, after: AFTER, lighthouse: LIGHTHOUSE, startedAt, finishedAt: new Date().toISOString(), runs: RUNS, pages: PAGES, rows }, null, 1))
const startedAt = new Date().toISOString()

if (token) {
  if (!PREFLIGHT) throw new Error('--preflight <local build URL> is required when a token is in use')
  for (const page of PAGES) {
    for (const device of ['mobile', 'desktop']) {
      const m = metrics(await lighthouse(`${PREFLIGHT}/${page}/`, device, path.join(OUT, 'raw', 'preflight.json')), PREFLIGHT)
      if (m.thirdParties.length) throw new Error(`${page} contacts ${m.thirdParties.join(', ')}; refusing to send a token there`)
    }
  }
  console.log('preflight: no third-party requests on any page')
}

const sites = { before: BEFORE, after: AFTER }
for (const page of PAGES) {
  for (const base of Object.values(sites)) for (let i = 0; i < 3; i++) await ttfb(`${base}/${page}/`)
  for (let i = 0; i < 10; i++) for (const [site, base] of Object.entries(sites)) rows.push({ page, site, device: 'network', run: i, ttfb: await ttfb(`${base}/${page}/`) })
  for (const device of ['mobile', 'desktop']) {
    for (let i = 0; i < RUNS; i++) {
      for (const [site, base] of i % 2 ? Object.entries(sites).reverse() : Object.entries(sites)) {
        const file = path.join(OUT, 'raw', `${site}-${device}-${page}-${i}.json`)
        const report = await lighthouse(`${base}/${page}/`, device, file).catch(async (e) => {
          if (e instanceof TokenLeak) throw e
          console.warn(`retry: ${e.message.slice(0, 160)}`)
          return lighthouse(`${base}/${page}/`, device, file)
        })
        rows.push({ page, site, device, run: i, ...metrics(report, base) })
        save()
      }
    }
    const of = (s) => rows.filter((r) => r.page === page && r.device === device && r.site === s).map((r) => r.score).join(' ')
    console.log(`${page} ${device}: before ${of('before')} | after ${of('after')}`)
  }
}
console.log('done')
