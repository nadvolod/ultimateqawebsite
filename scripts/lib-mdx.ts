/**
 * What a Post's MDX actually contains, read from its syntax tree rather than by pattern matching.
 * Shared by the converter and the build check, and needs neither the Archive nor the network.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import matter from 'gray-matter'
import GithubSlugger from 'github-slugger'
import type { Nodes, Root } from 'mdast'
import { toString } from 'mdast-util-to-string'
import remarkGfm from 'remark-gfm'
import remarkMdx from 'remark-mdx'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { visit } from 'unist-util-visit'

export const REPO = path.resolve(__dirname, '..')
export const POSTS = 'content/posts'
export const MANIFESTS = 'content/migration'

const COMPONENTS: Record<string, string[]> = {
  Figure: ['src', 'width', 'height', 'alt', 'caption', 'href'],
  YouTube: ['id', 'start', 'title'],
  Giphy: ['id'],
  a: ['id'],
}

export interface Contents {
  youtube: string[]
  giphy: string[]
  /** src → content hash */
  images: Record<string, string>
  code: string[]
  links: string[]
}

export interface Manifest {
  slug: string
  legacyId: number
  sourceHash: string
  /** Counted from the Legacy HTML by a separate, simpler reader than the converter. */
  source: { youtube: string[]; giphy: string[]; gists: Record<string, string[]>; images: number; code: number }
  published: Contents
  /** Every difference between source and published, with the reason a person accepted it. */
  exceptions: { kind: string; id: string; reason: string }[]
}

export const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex').slice(0, 16)
export const parseMdx = (body: string) => unified().use(remarkParse).use(remarkGfm).use(remarkMdx).parse(body) as Root

/** Read a Post's MDX. `problems` are things that must never ship, whatever the manifest says. */
export function inspect(file: string, publicDir = path.join(REPO, 'public')): { contents: Contents; problems: string[]; data: Record<string, unknown> } {
  const { data, content } = matter(fs.readFileSync(file, 'utf8'))
  const problems: string[] = []
  const contents: Contents = { youtube: [], giphy: [], images: {}, code: [], links: [] }
  let tree: Root
  try {
    tree = parseMdx(content)
  } catch (e) {
    return { contents, problems: [`does not parse: ${(e as Error).message}`], data }
  }
  const ids = new Set<string>()
  const slugger = new GithubSlugger()
  const anchors: string[] = []

  const image = (src: string) => {
    const full = path.join(publicDir, src)
    if (!src.startsWith('/') || !fs.existsSync(full) || fs.statSync(full).size === 0) problems.push(`missing image ${src}`)
    else contents.images[src] = hash(fs.readFileSync(full))
  }

  visit(tree, (node: Nodes) => {
    if (node.type === 'mdxjsEsm' || node.type === 'mdxFlowExpression' || node.type === 'mdxTextExpression') {
      problems.push(`JavaScript in content: ${node.value.slice(0, 60)}`)
    } else if (node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') {
      const allowed = COMPONENTS[node.name ?? '']
      if (!allowed) return void problems.push(`component <${node.name}> is not allowed`)
      const attrs: Record<string, string> = {}
      for (const a of node.attributes) {
        if (a.type !== 'mdxJsxAttribute' || typeof a.value !== 'string' || !allowed.includes(a.name)) problems.push(`<${node.name}> has an unexpected attribute`)
        else attrs[a.name] = a.value
      }
      if (node.name === 'YouTube') {
        if (!/^[\w-]{11}$/.test(attrs.id ?? '')) problems.push(`bad YouTube id ${attrs.id}`)
        contents.youtube.push(attrs.id)
      } else if (node.name === 'Giphy') {
        if (!/^[A-Za-z0-9]+$/.test(attrs.id ?? '')) problems.push(`bad Giphy id ${attrs.id}`)
        contents.giphy.push(attrs.id)
      } else if (node.name === 'Figure') {
        image(attrs.src ?? '')
        if (attrs.href) contents.links.push(attrs.href)
      } else if (attrs.id) {
        if (ids.has(attrs.id)) problems.push(`duplicate anchor #${attrs.id}`)
        ids.add(attrs.id)
      }
    } else if (node.type === 'heading') {
      anchors.push(slugger.slug(toString(node)))
    } else if (node.type === 'code') contents.code.push(hash(node.value))
    else if (node.type === 'link') contents.links.push(node.url)
    else if (node.type === 'image') problems.push(`plain Markdown image ${node.url}; use <Figure>`)
    else if (node.type === 'text' && /\[\/?et_pb|[-]/.test(node.value)) problems.push(`leftover markup: ${node.value.trim().slice(0, 70)}`)
  })
  if (typeof data.image === 'string') image(data.image)
  for (const id of anchors) {
    if (ids.has(id)) problems.push(`anchor #${id} duplicates a heading id`)
  }
  for (const id of anchors) ids.add(id)

  const slug = path.basename(file, '.mdx')
  for (const link of contents.links) {
    if (/^(javascript|data|vbscript):/i.test(link)) problems.push(`unsafe link ${link.slice(0, 40)}`)
    const own = link.startsWith('#') ? link : link.startsWith(`/${slug}/#`) ? link.slice(slug.length + 2) : ''
    if (own && !ids.has(decodeURIComponent(own.slice(1)))) problems.push(`broken fragment ${own}`)
  }
  return { contents, problems, data }
}

const tally = (values: string[]) => values.reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map<string, number>())

/** Differences between the Legacy source and the published Post that no exception explains. */
export function reconcile(m: Manifest): string[] {
  const excused = (kind: string) => m.exceptions.filter((e) => e.kind === kind)
  const out: string[] = []
  const used = new Set<object>()
  const compare = (kind: 'youtube' | 'giphy') => {
    const have = tally(m.published[kind])
    for (const [id, n] of tally(m.source[kind])) {
      const ex = excused(kind).filter((e) => e.id === id)
      ex.forEach((e) => used.add(e))
      if ((have.get(id) ?? 0) + ex.length !== n) out.push(`${kind} ${id}: ${n} in source, ${have.get(id) ?? 0} published`)
      have.delete(id)
    }
    for (const id of have.keys()) {
      const ex = excused(`${kind}-added`).filter((e) => e.id === id)
      ex.forEach((e) => used.add(e))
      if (!ex.length) out.push(`${kind} ${id} is not in the source`)
    }
  }
  compare('youtube')
  compare('giphy')
  const count = (kind: 'image' | 'code', source: number, published: number) => {
    const ex = excused(kind)
    ex.forEach((e) => used.add(e))
    if (published + ex.length !== source) out.push(`${kind}: ${source} in source, ${published} published, ${ex.length} explained`)
  }
  const gistBlocks = Object.values(m.source.gists).flat()
  const figures = Object.keys(m.published.images).filter((src) => !/\/00-[^/]+$/.test(src)).length
  count('image', m.source.images, figures)
  count('code', m.source.code + gistBlocks.length, m.published.code.length)
  const have = tally(m.published.code)
  for (const [id, blocks] of Object.entries(m.source.gists)) {
    const ex = excused('gist').filter((e) => e.id === id)
    ex.forEach((e) => used.add(e))
    if (!ex.length && (!blocks.length || blocks.some((b) => !have.get(b)))) out.push(`gist ${id} is missing or changed`)
  }
  for (const e of m.exceptions) {
    if (['youtube', 'giphy', 'youtube-added', 'giphy-added', 'gist'].includes(e.kind) && !used.has(e)) out.push(`stale exception: ${e.kind} ${e.id}`)
  }
  return out
}
