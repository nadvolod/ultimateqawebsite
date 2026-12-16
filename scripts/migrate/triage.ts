/**
 * Propose Keep, Merge or Retire for every Post and Page on the Legacy Site, for Nikolay to review.
 *
 *   npx tsx scripts/migrate/triage.ts [--analytics <Google Analytics Pages and screens.csv>] [--pages <Search Console Pages.csv>] [--links <Top linked pages.csv>] [--report <convert report.json>] [--keep-views <minimum>]
 *
 * Writes triage.csv to the private Archive, never to this repository: it holds traffic data.
 * Missing data stays "unknown". Without traffic the script proposes Keep for anything that converts cleanly, and
 * never proposes Merge or Retire, because those need evidence. A decision already in triage.csv is preserved.
 */
import fs from 'node:fs'
import path from 'node:path'
import { practicePage } from '../../src/data/practice-pages'
import { ARCHIVE, loadPages, loadPosts, ROOT, STAGING } from './lib/archive'
import { htmlToMdx } from './lib/html-to-mdx'

const arg = (name: string) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : undefined)
const OUT = path.join(ARCHIVE, 'triage.csv')
if (!path.relative(ROOT, OUT).startsWith('..')) throw new Error('triage.csv must not be written inside this public repository')

function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [[]]
  let cell = ''
  let quoted = false
  const input = text.replace(/^﻿/, '')
  for (let i = 0; i < input.length; i++) {
    const c = input[i]
    if (quoted) {
      if (c === '"' && input[i + 1] === '"') cell += input[++i]
      else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === ',' || c === '\n') {
      rows[rows.length - 1].push(cell.replace(/\r$/, ''))
      cell = ''
      if (c === '\n') rows.push([])
    } else cell += c
  }
  rows[rows.length - 1].push(cell)
  const [head, ...body] = rows.filter((r) => r.some(Boolean))
  return body.map((r) => Object.fromEntries((head ?? []).map((h, i) => [h.trim().toLowerCase(), r[i] ?? ''])))
}

/** Add up a Search Console column per path: http, www, query strings and a missing slash are the same page. */
function totals(file: string | undefined, column: string): Map<string, number> | undefined {
  if (!file) return undefined
  const sums = new Map<string, number>()
  for (const row of parseCsv(fs.readFileSync(file, 'utf8'))) {
    const url = row['top pages'] ?? row['page'] ?? row['target page'] ?? row['url']
    if (url === undefined || row[column] === undefined) throw new Error(`${file} has no "${column}" column; found ${Object.keys(row).join(', ')}`)
    const u = new URL(url)
    if (!/^(www\.)?ultimateqa\.com$/.test(u.hostname)) continue
    const p = u.pathname.replace(/\/?$/, '/')
    sums.set(p, (sums.get(p) ?? 0) + Number(row[column].replace(/,/g, '')))
  }
  return sums
}

/**
 * Views per path from a Google Analytics "Pages and screens" export. The file opens with # comment lines, may repeat
 * its table per date range, and lists paths instead of addresses.
 */
function analyticsViews(file: string | undefined): Map<string, number> | undefined {
  if (!file) return undefined
  const table = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split('\n').filter((l) => l.trim() && !l.startsWith('#')).join('\n')
  const sums = new Map<string, number>()
  for (const row of parseCsv(table)) {
    const page = Object.entries(row).find(([k]) => /^page path/.test(k))?.[1]
    if (page === undefined || row.views === undefined) throw new Error(`${file} needs "Page path" and "Views" columns; found ${Object.keys(row).join(', ')}`)
    if (!page.startsWith('/')) continue // (not set), (other) and the total
    const p = new URL(page, 'https://ultimateqa.com').pathname.replace(/\/?$/, '/')
    const views = Number(row.views.replace(/,/g, ''))
    if (!Number.isFinite(views)) throw new Error(`${file}: "${row.views}" is not a number of views for ${page}`)
    sums.set(p, (sums.get(p) ?? 0) + views)
  }
  if (!sums.size) throw new Error(`${file} lists no pages`)
  return sums
}

const views = analyticsViews(arg('analytics'))
const clicks = totals(arg('pages'), 'clicks')
const impressions = totals(arg('pages'), 'impressions')
const links = totals(arg('links'), 'incoming links')
const value = (m: Map<string, number> | undefined, p: string) => (m ? String(m.get(p) ?? 0) : 'unknown')

const reportFile = arg('report') ?? path.join(STAGING, 'report.json')
const warnings: Record<string, string[]> = fs.existsSync(reportFile) ? JSON.parse(fs.readFileSync(reportFile, 'utf8')) : {}
const published = new Set(fs.readdirSync(path.join(ROOT, 'content/posts')).map((f) => f.replace(/\.mdx$/, '')))

type Row = Record<'url' | 'id' | 'type' | 'title' | 'date' | 'words' | 'views' | 'clicks' | 'impressions' | 'inbound_links' | 'linked_from_posts' | 'proposed' | 'destination' | 'reason' | 'decision', string>
const previous = new Map(fs.existsSync(OUT) ? parseCsv(fs.readFileSync(OUT, 'utf8')).map((r) => [r.url, r]) : [])

const posts = loadPosts()
const pages = loadPages()
const internal = new Map<string, Set<string>>()
for (const item of [...posts, ...pages])
  for (const m of item.content.rendered.matchAll(/href=["']https?:\/\/(?:www\.)?ultimateqa\.com(\/[^"'?#]*)/g)) {
    const p = m[1].replace(/\/?$/, '/')
    if (p !== new URL(item.link).pathname) internal.set(p, (internal.get(p) ?? new Set()).add(item.link))
  }

/** Words a reader sees, without shortcodes, code or embed placeholders. */
const wordCount = (html: string, slug: string) =>
  htmlToMdx(html, slug).markdown.replace(/\uE000\d+\uE001/g, ' ').replace(/\[\/?et_pb_[^\]]*\]/g, ' ').replace(/\]\([^)]*\)/g, ' ').match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu)?.length ?? 0

const THIN = 100
/** With --analytics, posts under this many views go to Review unless one of our own pages links to them. */
const KEEP_VIEWS = Number(arg('keep-views') ?? 0)
if (!Number.isFinite(KEEP_VIEWS) || (KEEP_VIEWS && !views)) throw new Error('--keep-views needs a number and --analytics')
const pagesDir = path.join(ROOT, 'content/pages')
const ownPages = fs.readdirSync(pagesDir).map((f) => fs.readFileSync(path.join(pagesDir, f), 'utf8')).join('\n')
/** Pages this app already replaces with one of its own. */
const REPLACED = new Set(['/', '/blog/'])
const rows: Row[] = [...posts.map((p) => ['post', p] as const), ...pages.map((p) => ['page', p] as const)].map(([type, item]) => {
  const url = new URL(item.link).pathname
  const words = wordCount(item.content.rendered, item.slug)
  let proposed = 'Keep'
  let reason = 'Converts cleanly'
  if (practicePage(url)) reason = 'Practice Page, already frozen'
  else if (REPLACED.has(url)) reason = 'Replaced by a page on the new site'
  else if (type === 'post' && published.has(item.slug)) reason = 'Already on the new site'
  else if (type === 'page') [proposed, reason] = ['Review', 'Page: rebuild it, redirect it or remove it']
  else if (words < THIN) [proposed, reason] = ['Review', `Only ${words} words`]
  else if (!(item.slug in warnings)) [proposed, reason] = ['Review', 'Not converted yet']
  else if (warnings[item.slug].length) {
    const missing = warnings[item.slug].filter((w) => /^(featured-)?image /.test(w)).length
    const other = warnings[item.slug].length - missing
    const left = (fs.readFileSync(path.join(STAGING, 'content/posts', `${item.slug}.mdx`), 'utf8').match(/<Figure /g) ?? []).length
    proposed = 'Review'
    reason = [missing && `${missing} images can no longer be downloaded, ${left} remain`, other && `${other} other notes in the conversion report`].filter(Boolean).join('; ')
  }
  const seen = views?.get(url)
  if (KEEP_VIEWS && type === 'post' && reason === 'Converts cleanly' && (seen ?? 0) < KEEP_VIEWS) {
    if (ownPages.includes(`](${url})`)) reason = 'Converts cleanly; linked from one of our pages'
    else [proposed, reason] = ['Review', `Converts cleanly, but ${seen === undefined ? 'is not in the Analytics export' : `has only ${seen} views`}`]
  }
  return {
    url, id: String(item.id), type,
    title: item.title.rendered.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&'),
    date: item.date_gmt.slice(0, 10), words: String(words),
    // an export can stop early, so a page it leaves out is not proof of no visits
    views: views ? String(views.get(url) ?? 'not listed') : 'unknown',
    clicks: value(clicks, url), impressions: value(impressions, url), inbound_links: value(links, url),
    linked_from_posts: String(internal.get(url)?.size ?? 0),
    proposed, destination: previous.get(url)?.destination ?? '', reason, decision: previous.get(url)?.decision ?? '',
  }
})
const weight = (r: Row) => Number(r.views) || Number(r.clicks) || 0
rows.sort((a, b) => Number(b.proposed === 'Review') - Number(a.proposed === 'Review') || weight(b) - weight(a) || a.url.localeCompare(b.url))

// a cell starting with one of these would run as a formula when the sheet is opened
const quote = (s: string) => `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`
const columns = Object.keys(rows[0]) as (keyof Row)[]
fs.writeFileSync(OUT, `${[columns.join(','), ...rows.map((r) => columns.map((c) => quote(r[c])).join(','))].join('\n')}\n`)
const count = rows.reduce<Record<string, number>>((m, r) => ({ ...m, [`${r.type} ${r.proposed}`]: (m[`${r.type} ${r.proposed}`] ?? 0) + 1 }), {})
console.log(`${OUT}: ${rows.length} rows`, count, views || clicks ? '' : '(traffic unknown: pass --analytics or --pages)')
