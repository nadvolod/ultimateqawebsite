/**
 * Read-only access to the private Archive (nadvolod/ultimateqa-archive), plus a cache beside it for the few
 * things the snapshot lacks (gists, external images, uploads the REST API failed to list).
 * Once cached, a conversion needs no network. Set ULTIMATEQA_ARCHIVE to use another checkout.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const ROOT = path.resolve(__dirname, '../../..')
export const ARCHIVE = path.resolve(process.env.ULTIMATEQA_ARCHIVE ?? path.join(ROOT, '../ultimateqa-archive'))
export const STAGING = path.join(ROOT, '.migration/staging')
const CACHE = path.join(ARCHIVE, 'conversion-cache')

export interface LegacyPost {
  id: number
  slug: string
  link: string
  date_gmt: string
  modified_gmt: string
  title: { rendered: string }
  excerpt: { rendered: string }
  content: { rendered: string }
  categories: number[]
  jetpack_featured_media_url?: string
  yoast_head_json?: { title?: string; description?: string }
}

export const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')

function readJson<T>(file: string): T {
  const full = path.join(ARCHIVE, 'wp-json', file)
  if (!fs.existsSync(full)) throw new Error(`Archive not found at ${full}. Clone nadvolod/ultimateqa-archive or set ULTIMATEQA_ARCHIVE.`)
  return JSON.parse(fs.readFileSync(full, 'utf8')) as T
}

export const loadPosts = () => readJson<LegacyPost[]>('posts.json')
export const loadPages = () => readJson<LegacyPost[]>('pages.json')
export const loadCategories = () =>
  new Map(readJson<{ id: number; slug: string }[]>('categories.json').map((c) => [c.id, c.slug]))

async function cached(key: string, load: () => Promise<Buffer>): Promise<Buffer> {
  const file = path.join(CACHE, key)
  if (fs.existsSync(file)) return fs.readFileSync(file)
  if (process.env.MIGRATION_OFFLINE === '1') throw new Error(`offline and not cached: ${key}`)
  const data = await load()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, data)
  return data
}

async function get(url: string, headers: Record<string, string> = {}): Promise<Response> {
  let last: unknown
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'content-migration', ...headers }, signal: AbortSignal.timeout(30_000) })
      if (res.ok) return res
      if (res.status < 500 && res.status !== 429) throw Object.assign(new Error(`${res.status} ${url}`), { final: true })
      last = new Error(`${res.status} ${url}`)
    } catch (e) {
      if ((e as { final?: boolean }).final) throw e
      last = e
    }
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt))
  }
  throw last
}

const UPLOADS = /^https?:\/\/(?:www\.)?(?:ultimateqa\.com|ultimateqa(?:\.staging)?\.wpmudev\.host)\/wp-content\/uploads\/([^?#]+)/i

/** The archived file for an uploads URL: exact, then the unresized original, then WordPress's -scaled copy. */
function archivedUpload(url: string): string | undefined {
  const rel = url.match(UPLOADS)?.[1]
  if (!rel) return undefined
  const exact = decodeURIComponent(rel)
  const original = exact.replace(/-\d+x\d+(?=\.\w+$)/, '')
  const media = path.join(ARCHIVE, 'media')
  return [original, original.replace(/(?=\.\w+$)/, '-scaled'), original.replace(/-scaled(?=\.\w+$)/, ''), exact]
    .map((p) => path.resolve(media, p))
    .find((p) => p.startsWith(media + path.sep) && fs.existsSync(p) && fs.statSync(p).size > 0)
}

export async function readImage(url: string): Promise<Buffer> {
  const override = path.join(CACHE, 'images', sha256(url))
  const local = fs.existsSync(override) ? override : archivedUpload(url)
  if (local) return fs.readFileSync(local)
  return cached(`images/${sha256(url)}`, async () => {
    const res = await get(url)
    const type = res.headers.get('content-type') ?? ''
    if (!/^(image\/|application\/octet-stream|binary\/)/.test(type)) throw new Error(`not an image (${type}) ${url}`)
    return Buffer.from(await res.arrayBuffer())
  })
}

export interface GistFile {
  filename: string
  language: string | null
  content: string
}

export async function readGist(id: string): Promise<GistFile[]> {
  const raw = await cached(`gists/${id}.json`, async () => {
    const auth: Record<string, string> = process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}
    const res = await get(`https://api.github.com/gists/${id}`, { Accept: 'application/vnd.github+json', ...auth })
    const gist = (await res.json()) as { history: { version: string }[]; files: Record<string, GistFile & { truncated: boolean }> }
    const files = Object.values(gist.files)
    if (files.some((f) => f.truncated)) throw new Error(`gist ${id} is truncated by the API`)
    return Buffer.from(
      JSON.stringify({ id, revision: gist.history[0]?.version, files: files.map(({ filename, language, content }) => ({ filename, language, content })) }, null, 1)
    )
  })
  return (JSON.parse(raw.toString('utf8')) as { files: GistFile[] }).files
}
