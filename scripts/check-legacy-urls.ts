/**
 * Request every Legacy URL from a running copy of this site and check who answers and with what.
 *
 *   npx tsx scripts/check-legacy-urls.ts http://localhost:3000            undecided URLs are counted, not failed
 *   npx tsx scripts/check-legacy-urls.ts https://ultimateqa.com --final   cutover gate: undecided URLs fail
 *   vercel env run -- npm run check:urls -- <preview URL>                 a protected preview
 *   --json <file> saves the report
 *
 * Redirects are followed by hand and pinned to the copy under test, so WordPress can never answer for a page
 * this site is missing. Each URL must be a 200 with the right content, one 301/308 to such a page, or an approved 410.
 */
import fs from 'node:fs'
import path from 'node:path'
import matter from 'gray-matter'
import { practicePage } from '../src/data/practice-pages'
import { EXTERNAL_HOSTS, resolveLegacy } from '../src/lib/legacy'

const ROOT = path.resolve(__dirname, '..')
const args = process.argv.slice(2)
const base = args.find((a) => /^https?:/.test(a))
const final = args.includes('--final')
const jsonFile = args.includes('--json') ? args[args.indexOf('--json') + 1] : undefined
if (!base) throw new Error('usage: check-legacy-urls.ts <base URL> [--final] [--json <file>]')
const origin = new URL(base).origin
const OWN_HOSTS = new Set(['ultimateqa.com', 'www.ultimateqa.com', 'home.ultimateqa.com', new URL(origin).host])

const inventory = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/legacy-urls.json'), 'utf8')) as Record<string, string>
const titles = new Map(
  ['content/posts', 'content/pages'].flatMap((dir) =>
    fs.readdirSync(path.join(ROOT, dir)).flatMap((f): [string, string][] => {
      const { data } = matter(fs.readFileSync(path.join(ROOT, dir, f), 'utf8'))
      return data.status === 'draft' ? [] : [[`/${f.replace(/\.mdx$/, '')}/`, String(data.title)]]
    })
  )
)
const APP = /^\/(?:|blog\/(?:note-my-life\/)?|library\/(?:topic\/[\w-]+\/)?|feed\/)$/

// Every request goes to `origin` and redirects are not followed, so the token cannot reach another host.
const token = origin.endsWith('.vercel.app') ? process.env.VERCEL_OIDC_TOKEN : undefined
const auth: Record<string, string> = token ? { 'x-vercel-trusted-oidc-idp-token': token } : {}
async function get(pathname: string): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetch(origin + pathname, { redirect: 'manual', headers: auth, signal: AbortSignal.timeout(20_000) })
    } catch (e) {
      if (attempt === 2) throw e
    }
  }
}

const text = (html: string) =>
  html.replace(/<!--.*?-->/g, '').replace(/<[^>]+>/g, '').replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()

/** Why a 200 at `pathname` is not the page we expect there, or null if it is. */
async function wrongContent(pathname: string, res: Response): Promise<string | null> {
  if (res.status !== 200) return `answered ${res.status}`
  const server = [...res.headers].map(([k, v]) => `${k}: ${v}`).join('\n')
  if (/wpmudev|x-redirect-by: wordpress|\/wp-json\//i.test(server)) return 'answered by WordPress'
  const html = await res.text()
  const title = titles.get(pathname)
  if (title) {
    const h1 = text(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? '')
    if (h1 !== title.replace(/\s+/g, ' ').trim()) return `shows "${h1}", not "${title}"`
    if (!html.includes(`<link rel="canonical" href="https://ultimateqa.com${pathname}"`)) return 'has the wrong canonical'
    if (/<meta name="robots" content="[^"]*noindex/.test(html)) return 'is noindex'
    return null
  }
  if (practicePage(pathname)) return html.includes('et_pb_') || html.includes('entry-content') ? null : 'is not the frozen Practice Page'
  return APP.test(pathname) ? null : 'is served but nothing here says what it should be'
}

type Outcome = { kind: string; result: 'ok' | 'pending' | 'fail'; detail: string }

async function check(url: string, kind: string): Promise<Outcome> {
  const fail = (detail: string): Outcome => ({ kind, result: 'fail', detail })
  const decision = resolveLegacy(url, new URLSearchParams())
  const served = titles.has(decodeURIComponent(url)) || practicePage(url) || APP.test(url)
  const res = await get(url)

  if (decision?.status === 410) return res.status === 410 ? { kind, result: 'ok', detail: 'gone' } : fail(`should be 410, is ${res.status}`)
  if (decision) {
    if (res.status !== 301 && res.status !== 308) return fail(`should redirect to ${decision.to}, answered ${res.status}`)
    const target = new URL(res.headers.get('location') ?? '', origin)
    if (EXTERNAL_HOSTS.includes(target.host)) return target.href === decision.to ? { kind, result: 'ok', detail: 'redirect' } : fail(`redirects to ${target.href}`)
    if (!OWN_HOSTS.has(target.host)) return fail(`redirects off-site to ${target.href}`)
    if (target.pathname !== decision.to) return fail(`redirects to ${target.pathname}, not ${decision.to}`)
    const wrong = await wrongContent(target.pathname, await get(target.pathname))
    return wrong ? fail(`redirects to ${target.pathname}, which ${wrong}`) : { kind, result: 'ok', detail: 'redirect' }
  }
  if (served) {
    const wrong = await wrongContent(decodeURIComponent(url), res)
    return wrong ? fail(wrong) : { kind, result: 'ok', detail: 'served' }
  }
  if (res.status !== 404) return fail(`has no decision but answered ${res.status}`)
  return { kind, result: 'pending', detail: 'not migrated and no decision' }
}

/** Behaviour that no single inventory entry covers. */
async function extras(): Promise<string[]> {
  const out: string[] = []
  const expect = async (p: string, status: number, location?: string) => {
    const res = await get(p)
    const to = res.headers.get('location')
    if (res.status !== status) out.push(`${p} answered ${res.status}, expected ${status}`)
    else if (location && new URL(to ?? '', origin).pathname + new URL(to ?? '', origin).search !== location) out.push(`${p} went to ${to}, expected ${location}`)
  }
  const [slug] = titles.keys()
  const id = Object.entries(JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/legacy/posts.json'), 'utf8')) as Record<string, string>).find(([, s]) => `/${s}/` === slug)?.[0]
  await expect('/this-page-never-existed/', 404)
  await expect('/%E0%A4%A/', 400).catch(() => undefined)
  await expect(slug.slice(0, -1), 308, slug)
  await expect(`${slug.slice(0, -1)}?utm_source=a`, 308, `${slug}?utm_source=a`)
  if (id) await expect(`/?p=${id}`, 308, slug)
  await expect('/category/react', 308, '/library/topic/web-development/')
  await expect('/category/random/', 404)
  const sitemap = await (await get('/sitemap.xml')).text()
  const listed = new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname))
  for (const p of titles.keys()) if (!listed.has(encodeURI(p))) out.push(`${p} is missing from sitemap.xml`)
  for (const p of listed) if (resolveLegacy(p, new URLSearchParams())) out.push(`${p} is in sitemap.xml but redirects`)
  if (final) {
    for (const m of sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)) if (new URL(m[1]).origin !== 'https://ultimateqa.com') out.push(`sitemap lists ${m[1]}`)
    const robots = await (await get('/robots.txt')).text()
    if (/^Disallow:\s*\/\s*$/m.test(robots)) out.push('robots.txt blocks the whole site')
  }
  for (const [p, forms] of [['/filling-out-forms/', 2], ['/complicated-page/', 3]] as const) {
    for (let n = 0; n < forms; n++) {
      const body = new FormData()
      body.set(`et_pb_contactform_submit_${n}`, 'et_contact_proccess')
      const html = await (await fetch(origin + p, { method: 'POST', body, headers: auth, redirect: 'manual' })).text()
      const container = html.split(`id="et_pb_contact_form_${n}"`)[1]?.slice(0, 400) ?? ''
      if (!container.includes('Thanks for contacting us')) out.push(`${p} form ${n} did not confirm`)
    }
  }
  return out
}

async function main() {
  const report: Record<string, Outcome> = {}
  const queue = Object.entries(inventory)
  await Promise.all(
    Array.from({ length: 12 }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const [url, kind] = next
        report[url] = await check(url, kind).catch((e: Error) => ({ kind, result: 'fail' as const, detail: e.message }))
      }
    })
  )
  const other = await extras()
  if (jsonFile) fs.writeFileSync(jsonFile, JSON.stringify({ base: origin, at: new Date().toISOString(), other, urls: report }, null, 1))
  const count = (kind: string, result: string) => Object.values(report).filter((r) => r.kind === kind && r.result === result).length
  console.table(Object.fromEntries([...new Set(Object.values(inventory))].map((k) => [k, { ok: count(k, 'ok'), pending: count(k, 'pending'), fail: count(k, 'fail') }])))
  const bad = Object.entries(report).filter(([, r]) => r.result === 'fail' || (final && r.result === 'pending'))
  bad.slice(0, 40).forEach(([u, r]) => console.error(`  ${u} ${r.detail}`))
  other.forEach((o) => console.error(`  ${o}`))
  if (bad.length || other.length) {
    console.error(`${bad.length + other.length} problems`)
    process.exit(1)
  }
  console.log('No failures')
}

main()
