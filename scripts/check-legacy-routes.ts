/**
 * Fails the build if a redirect loops, chains, hides a real page or points at one that does not exist.
 *
 *   npx tsx scripts/check-legacy-routes.ts           check
 *   npx tsx scripts/check-legacy-routes.ts --write   refresh src/data/legacy/posts.json after publishing Posts
 */
import fs from 'node:fs'
import path from 'node:path'
import matter from 'gray-matter'
import { PRACTICE_PAGES } from '../src/data/practice-pages'
import { TOPICS } from '../src/data/topics'
import { EXTERNAL_HOSTS } from '../src/lib/legacy'

const ROOT = path.resolve(__dirname, '..')
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'))
const mdx = (dir: string) =>
  fs.readdirSync(path.join(ROOT, 'content', dir)).filter((f) => f.endsWith('.mdx') && matter(fs.readFileSync(path.join(ROOT, 'content', dir, f), 'utf8')).data.status !== 'draft')

const ids: Record<string, string> = {}
for (const f of mdx('posts')) {
  const { legacyId } = matter(fs.readFileSync(path.join(ROOT, 'content/posts', f), 'utf8')).data
  if (legacyId) ids[legacyId] = f.replace(/\.mdx$/, '')
}
const postsFile = path.join(ROOT, 'src/data/legacy/posts.json')
const expected = `${JSON.stringify(ids)}\n`
if (process.argv.includes('--write')) fs.writeFileSync(postsFile, expected)

/** Static routes in src/app, e.g. /blog/ and /library/. Dynamic ones are added from content below. */
function appRoutes(dir = path.join(ROOT, 'src/app'), route = '/'): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) return /^[[_(]|^api$/.test(e.name) ? [] : appRoutes(path.join(dir, e.name), `${route}${e.name}/`)
    return /^(page|route)\.tsx?$/.test(e.name) ? [route] : []
  })
}
const owned = [
  ...appRoutes(),
  ...TOPICS.map((t) => `/library/topic/${t.slug}/`),
  ...PRACTICE_PAGES.map((p) => p.path),
  ...mdx('posts').map((f) => `/${f.replace(/\.mdx$/, '')}/`),
  ...mdx('pages').map((f) => `/${f.replace(/\.mdx$/, '')}/`),
  ...mdx('note-my-life').map((f) => `/blog/note-my-life/${f.replace(/\.mdx$/, '')}/`),
]
const routes = new Set(owned)
const failures = owned.filter((r, i) => owned.indexOf(r) !== i).map((r) => `${r} is served by two routes`)
if (fs.readFileSync(postsFile, 'utf8') !== expected) failures.push('src/data/legacy/posts.json is out of date; run npm run migrate:routes')

const mapFile = path.join(ROOT, 'src/data/legacy/redirects.json')
const map = read('src/data/legacy/redirects.json') as { redirects: Record<string, string>; waiting: Record<string, string>; gone: string[] }
for (const [from, to] of Object.entries(map.waiting)) {
  if (!routes.has(to)) continue
  if (!process.argv.includes('--write')) failures.push(`${from} → ${to} can be switched on; run npm run migrate:routes`)
  else {
    map.redirects[from] = to
    delete map.waiting[from]
  }
}
if (process.argv.includes('--write')) fs.writeFileSync(mapFile, `${JSON.stringify(map, null, 2)}\n`)
const { redirects, gone } = map
for (const [from, to] of Object.entries(redirects)) {
  if (!/^\/.*\/$/.test(from)) failures.push(`${from} must start and end with a slash`)
  if (routes.has(from)) failures.push(`${from} redirects but is also a real page`)
  if (!to.startsWith('/')) {
    if (!EXTERNAL_HOSTS.some((h) => to.startsWith(`https://${h}/`))) failures.push(`${from} → ${to}: host is not in EXTERNAL_HOSTS`)
  } else if (to in redirects) failures.push(`${from} → ${to} is a chain; point it at ${redirects[to]}`)
  else if (!routes.has(to.split(/[?#]/)[0])) failures.push(`${from} → ${to}, which does not exist`)
}
for (const p of gone) if (routes.has(p) || p in redirects) failures.push(`${p} is marked gone but still has a page or redirect`)

if (failures.length) {
  console.error(`Legacy route check failed:\n  ${failures.join('\n  ')}`)
  process.exit(1)
}
console.log(`Legacy routes ok (${routes.size} pages, ${Object.keys(redirects).length} redirects, ${gone.length} gone)`)
