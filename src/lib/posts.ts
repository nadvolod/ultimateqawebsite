import fs from 'node:fs'
import path from 'node:path'
import matter from 'gray-matter'
import GithubSlugger from 'github-slugger'
import type { Root } from 'mdast'
import { toString } from 'mdast-util-to-string'
import remarkGfm from 'remark-gfm'
import remarkMdx from 'remark-mdx'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { visit } from 'unist-util-visit'
import type { BlogEntry, Post, PostFrontmatter } from '@/types'
import { BRIDGE_POSTS } from '@/data/goals'

const CONTENT_DIR = path.join(process.cwd(), 'content')
const WORDS_PER_MINUTE = 230
/** Drafts appear in `next dev` and in builds with SHOW_DRAFTS=1 (set only for Vercel previews). */
export const SHOW_DRAFTS = process.env.NODE_ENV !== 'production' || process.env.SHOW_DRAFTS === '1'

let cache: Post[] | null = null

function readDir(dir: string): Post[] {
  const full = path.join(CONTENT_DIR, dir)
  if (!fs.existsSync(full)) return []
  return fs
    .readdirSync(full)
    .filter((f) => f.endsWith('.mdx'))
    .map((file) => {
      const { data, content } = matter(fs.readFileSync(path.join(full, file), 'utf8'))
      const words = content.replace(/```[\s\S]*?```/g, '').split(/\s+/).length
      return {
        ...(data as PostFrontmatter),
        slug: file.replace(/\.mdx$/, ''),
        body: content,
        readingMinutes: Math.max(1, Math.round(words / WORDS_PER_MINUTE)),
      }
    })
}

function loadPosts(): Post[] {
  // `next dev` must see edits: MDX files are read from disk, so nothing invalidates this cache
  if (cache && process.env.NODE_ENV === 'production') return cache
  // Note My Life files live beside posts so a root-level Legacy slug is never taken by an app update.
  cache = [...readDir('posts'), ...readDir('note-my-life'), ...(SHOW_DRAFTS ? readDir('drafts') : [])].sort((a, b) =>
    b.date.localeCompare(a.date)
  )
  return cache
}

export function getAllPosts(): Post[] {
  return loadPosts().filter((p) => p.section !== 'note-my-life')
}

/** Published Note My Life updates. Drafts in that folder follow the same SHOW_DRAFTS rule as other drafts. */
export function getNoteMyLifePosts(): Post[] {
  return loadPosts().filter((p) => p.section === 'note-my-life' && (p.status !== 'draft' || SHOW_DRAFTS))
}

/** Engineering Library Posts: everything with a Topic. */
export function getLibraryPosts(): Post[] {
  return getAllPosts().filter((p) => p.topic)
}

/** The /blog front page: Blog Posts plus Bridge Posts, newest first. */
export function getBlogEntries(): BlogEntry[] {
  const own = getAllPosts()
    .filter((p) => p.goal)
    .map((p) => toEntry(p, p.description, false))
  const bridged = BRIDGE_POSTS.flatMap((b) => {
    const post = getPost(b.slug)
    return post ? [toEntry({ ...post, goal: b.goal }, b.pitch, true)] : []
  })
  return [...own, ...bridged].sort((a, b) => b.date.localeCompare(a.date))
}

function toEntry(p: Post, dek: string, fromLibrary: boolean): BlogEntry {
  return {
    slug: p.slug,
    title: p.title,
    dek,
    goal: p.goal!,
    date: p.date,
    readingMinutes: p.readingMinutes,
    placement: p.placement,
    image: p.image,
    draft: p.status === 'draft',
    fromLibrary,
  }
}

export function getPost(slug: string): Post | undefined {
  return getAllPosts().find((p) => p.slug === slug)
}

export function getNoteMyLifePost(slug: string): Post | undefined {
  return getNoteMyLifePosts().find((p) => p.slug === slug)
}

export function getPostsByTopic(topic: string): Post[] {
  return getAllPosts().filter((p) => p.topic === topic)
}

export interface Heading {
  id: string
  text: string
  level: 2 | 3
}

const parse = (body: string) => unified().use(remarkParse).use(remarkGfm).use(remarkMdx).parse(body) as Root

/** h2/h3 headings with the same ids rehype-slug will generate. */
export function getHeadings(body: string): Heading[] {
  const slugger = new GithubSlugger()
  const headings: Heading[] = []
  visit(parse(body), 'heading', (node) => {
    const text = toString(node)
    const id = slugger.slug(text)
    if (node.depth === 2 || node.depth === 3) headings.push({ id, text, level: node.depth })
  })
  return headings
}

/**
 * Insert <OfferSlot /> near `ratio` of the way through: before the closest h2, else the closest h3,
 * else between two paragraphs. Short Posts with nowhere sensible get it at the end.
 */
export function withOfferSlot(body: string, ratio = 0.4): string {
  const nodes = parse(body).children
  const start = (i: number) => nodes[i].position!.start.offset!
  const isHeading = (i: number, depth: number) => {
    const n = nodes[i]
    return n.type === 'heading' && n.depth === depth
  }
  const usable = nodes.map((_, i) => i).filter((i) => i > 0 && start(i) >= body.length * 0.15 && start(i) <= body.length * 0.85)
  const choices = [
    usable.filter((i) => isHeading(i, 2)),
    usable.filter((i) => isHeading(i, 3)),
    usable.filter((i) => nodes[i].type === 'paragraph' && nodes[i - 1].type === 'paragraph'),
  ].find((c) => c.length)
  const slot = '<OfferSlot />'
  if (!choices) return `${body}\n\n${slot}\n`
  let at = choices.reduce((best, i) => (Math.abs(start(i) - body.length * ratio) < Math.abs(start(best) - body.length * ratio) ? i : best))
  // keep Legacy anchors attached to the heading they precede
  for (let prev = nodes[at - 1]; at > 1 && prev.type === 'mdxJsxFlowElement' && prev.name === 'a'; prev = nodes[at - 1]) at--
  return `${body.slice(0, start(at))}${slot}\n\n${body.slice(start(at))}`
}
