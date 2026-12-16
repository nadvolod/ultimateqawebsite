/**
 * List every public Legacy URL from the Archive's sitemaps and REST records.
 *
 *   npx tsx scripts/migrate/build-url-inventory.ts
 *
 * Writes content/legacy-urls.json (path → kind, what scripts/check-legacy-urls.ts tests) and
 * src/data/legacy/attachments.json. Both hold only addresses that were already public.
 */
import fs from 'node:fs'
import path from 'node:path'
import { ARCHIVE, loadPages, loadPosts, ROOT } from './lib/archive'

const locs = (file: string) =>
  [...fs.readFileSync(path.join(ARCHIVE, 'sitemaps', file), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1].replace(/&amp;/g, '&')).pathname)

const urls: Record<string, string> = {}
const add = (paths: string[], kind: string) => paths.forEach((p) => (urls[p] ??= kind))
add(loadPosts().map((p) => new URL(p.link).pathname), 'post')
add(loadPages().map((p) => new URL(p.link).pathname), 'page')
add(locs('post-sitemap.xml'), 'post')
add(locs('page-sitemap.xml'), 'page')
add(locs('category-sitemap.xml'), 'category')
add(locs('post_tag-sitemap.xml'), 'tag')
add(locs('author-sitemap.xml'), 'author')
const attachments = [...locs('attachment-sitemap.xml'), ...locs('attachment-sitemap2.xml')]
add(attachments, 'attachment')
add(['/feed/'], 'feed')
// old addresses that Posts and Pages still link to but no sitemap lists
for (const item of [...loadPosts(), ...loadPages()])
  for (const m of item.content.rendered.matchAll(/href=["'](?:https?:\/\/(?:www\.)?ultimateqa\.com)?(\/[\w%-][\w%/.-]*)/g)) {
    const p = m[1].replace(/\/*$/, '/')
    if (!/^\/(wp-|cdn-cgi)|\.[a-z\d]{2,4}\/$|%20/i.test(p)) add([p], 'linked')
  }

const byParent: Record<string, string[]> = {}
for (const p of attachments) {
  const nested = decodeURIComponent(p).match(/^\/([^/]+)\/([^/]+)\/$/)
  if (nested) (byParent[nested[1]] ??= []).push(nested[2])
}
const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)))
fs.writeFileSync(path.join(ROOT, 'content/legacy-urls.json'), `${JSON.stringify(sorted(urls), null, 1)}\n`)
fs.writeFileSync(path.join(ROOT, 'src/data/legacy/attachments.json'), `${JSON.stringify(sorted(byParent))}\n`)
const kinds = Object.values(urls).reduce<Record<string, number>>((m, k) => ({ ...m, [k]: (m[k] ?? 0) + 1 }), {})
console.log(`${Object.keys(urls).length} URLs`, kinds)
