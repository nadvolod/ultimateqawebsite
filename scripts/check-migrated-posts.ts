/**
 * Fails the build if a migrated Post no longer matches its manifest in content/migration/: a video, gist, image or
 * code block that went missing or changed, a broken anchor, or content MDX would execute. Needs no Archive or network.
 *
 *   npx tsx scripts/check-migrated-posts.ts            check
 *   npx tsx scripts/check-migrated-posts.ts --accept <slug> ...   record a reviewed hand edit
 */
import fs from 'node:fs'
import path from 'node:path'
import { inspect, MANIFESTS, POSTS, reconcile, REPO, type Contents, type Manifest } from './lib-mdx'

const accept = process.argv.includes('--accept') ? process.argv.slice(process.argv.indexOf('--accept') + 1) : []
const list = (dir: string, ext: string) => fs.readdirSync(path.join(REPO, dir)).filter((f) => f.endsWith(ext)).map((f) => f.slice(0, -ext.length))
const manifestFile = (slug: string) => path.join(REPO, MANIFESTS, `${slug}.json`)
const KINDS: (keyof Contents)[] = ['youtube', 'giphy', 'images', 'code', 'links']

const posts = list(POSTS, '.mdx')
const failures: string[] = []
for (const slug of posts) {
  const { contents, problems, data } = inspect(path.join(REPO, POSTS, `${slug}.mdx`))
  const fail = (p: string) => failures.push(`${slug}: ${p}`)
  for (const key of ['title', 'description', 'date', 'topic']) if (!data[key]) fail(`front matter has no ${key}`)
  problems.forEach(fail)
  if (!fs.existsSync(manifestFile(slug))) {
    if (data.legacyId) fail('migrated Post has no manifest')
    continue
  }
  const manifest = JSON.parse(fs.readFileSync(manifestFile(slug), 'utf8')) as Manifest
  if (accept.includes(slug)) {
    manifest.published = contents
    fs.writeFileSync(manifestFile(slug), `${JSON.stringify(manifest, null, 1)}\n`)
  }
  for (const kind of KINDS) {
    if (JSON.stringify(contents[kind]) !== JSON.stringify(manifest.published[kind])) fail(`${kind} changed since it was reviewed (run with --accept ${slug} if intended)`)
  }
  reconcile(manifest).forEach(fail)
}
for (const slug of list(MANIFESTS, '.json')) if (!posts.includes(slug)) failures.push(`${slug}: manifest has no Post`)

if (failures.length) {
  console.error(`Migrated Post check failed:\n  ${failures.join('\n  ')}`)
  process.exit(1)
}
console.log(`Migrated Posts match their manifests (${posts.length} checked)`)
