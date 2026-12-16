/**
 * Convert Legacy Site Posts from the private Archive into MDX, in a staging folder.
 *
 *   GITHUB_TOKEN=$(gh auth token) npx tsx scripts/migrate/convert-posts.ts <slug> [<slug> ...]
 *   ... --all                 every Post not already in content/posts
 *   ... --publish <slug> ...  copy reviewed Posts from staging into the site (refuses to overwrite; --force to replace)
 *
 * Nothing outside .migration/ changes without --publish. Set MIGRATION_OFFLINE=1 to prove a run needs no network.
 */
import fs from 'node:fs'
import path from 'node:path'
import GithubSlugger from 'github-slugger'
import { imageSize } from 'image-size'
import { toString } from 'mdast-util-to-string'
import { visit } from 'unist-util-visit'
import { bundledLanguages, bundledLanguagesAlias } from 'shiki'
import sharp from 'sharp'
import { topicForCategories } from '../../src/data/topics'
import { hash, inspect, MANIFESTS, parseMdx, POSTS, reconcile, type Manifest } from '../lib-mdx'
import { loadCategories, loadPosts, readGist, readImage, ROOT, sha256, STAGING, type LegacyPost } from './lib/archive'
import { escapeForMdx, fence, fillToken, htmlToMdx, jsxAttr, type Asset, type Omission } from './lib/html-to-mdx'
import { readSource, wordsOf } from './lib/source-inventory'

const MAX_WIDTH = 1600

const decode = (s: string) =>
  s
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ')
    .replace(/&hellip;/g, '…')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/[﻿￼​]/g, '')
    .trim()

function summary(text: string, max = 160): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const sentence = cut.lastIndexOf('. ')
  return sentence > 80 ? cut.slice(0, sentence + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`
}

function shikiLang(language: string | null): string {
  const lang = (language ?? '').toLowerCase().replace('c#', 'csharp').replace('c++', 'cpp').replace(/\s+/g, '-')
  return lang in bundledLanguages || lang in bundledLanguagesAlias ? lang : 'text'
}

async function saveImage(url: string, slug: string, index: number) {
  const original = await readImage(url)
  const animated = /^GIF8/.test(original.subarray(0, 4).toString('latin1'))
  const { data, info } = await sharp(original, { animated, limitInputPixels: false })
    .rotate()
    .resize({ width: MAX_WIDTH, withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer({ resolveWithObject: true })
  const base = path
    .basename(decodeURIComponent(new URL(url).pathname))
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[^a-z0-9-]+/gi, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '')
  const name = `${String(index).padStart(2, '0')}-${base || 'image'}.webp`
  const dir = path.join(STAGING, 'public/blog', slug)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, name), data)
  return { src: `/blog/${slug}/${name}`, width: info.width, height: info.pageHeight ?? imageSize(data).height }
}

/** Source words with no counterpart in the output, ignoring order and punctuation. */
function missingWords(source: string[], mdx: string): string[] {
  const have = new Map<string, number>()
  for (const w of wordsOf(mdx)) have.set(w, (have.get(w) ?? 0) + 1)
  return source.filter((w) => {
    const n = have.get(w) ?? 0
    have.set(w, n - 1)
    return n <= 0
  })
}

/** Plain text nodes only, where leftover Markdown would be visible to readers. */
function proseOf(file: string): string {
  const parts: string[] = []
  visit(parseMdx(fs.readFileSync(file, 'utf8').split('\n---\n').slice(1).join('\n---\n')), 'text', (t) => void parts.push(t.value))
  return parts.join(' ')
}

async function convert(post: LegacyPost, categories: Map<number, string>): Promise<string[]> {
  const slug = decodeURIComponent(post.slug).replace(/[￼﻿]/g, '')
  const html = post.content.rendered
  const draft = htmlToMdx(html, slug)
  const exceptions: Omission[] = [...draft.omissions]
  const source = readSource(html)
  let { markdown } = draft
  let index = 0

  const render = async (asset: Asset): Promise<string> => {
    if (asset.kind === 'mdx') return asset.mdx
    if (asset.kind === 'anchor') return asset.id && `<a id=${jsxAttr(asset.id)} />`
    if (asset.kind === 'code') return fence(asset.code, shikiLang(asset.lang || null).replace(/^text$/, ''))
    if (asset.kind === 'gist') {
      try {
        const files = (await readGist(asset.id)).filter((f) => !asset.file || f.filename === asset.file)
        const blocks = files.map((f) => ({ ...f, content: f.content.replace(/\r\n?/g, '\n').replace(/^\n+|\s+$/g, '') })).filter((f) => f.content)
        if (!blocks.length) throw new Error('gist is empty')
        source.gists[asset.id] = [...(source.gists[asset.id] ?? []), ...blocks.map((f) => hash(f.content))]
        return blocks.map((f) => fence(f.content, shikiLang(f.language), f.filename)).join('\n\n')
      } catch (e) {
        exceptions.push({ kind: 'gist', id: asset.id, reason: `unavailable: ${(e as Error).message}` })
        return `[View the code on GitHub](https://gist.github.com/${asset.id})`
      }
    }
    try {
      const { src, width, height } = await saveImage(asset.url, slug, ++index)
      const attrs = [`src="${src}"`, `width="${width}"`, `height="${height}"`, `alt=${jsxAttr(asset.alt)}`]
      if (asset.caption) attrs.push(`caption=${jsxAttr(asset.caption)}`)
      if (asset.href) attrs.push(`href=${jsxAttr(asset.href)}`)
      return `<Figure ${attrs.join(' ')} />`
    } catch (e) {
      exceptions.push({ kind: 'image', id: asset.url, reason: `unavailable: ${(e as Error).message}` })
      return asset.caption ? escapeForMdx(asset.caption) : ''
    }
  }
  // a Legacy anchor is only needed where the generated heading ids do not already provide it
  const slugger = new GithubSlugger()
  const taken = new Set<string>()
  visit(parseMdx(markdown), 'heading', (h) => void taken.add(slugger.slug(toString(h))))
  for (const asset of draft.assets.values()) {
    if (asset.kind !== 'anchor') continue
    if (taken.has(asset.id)) asset.id = ''
    else taken.add(asset.id)
  }
  for (const [key, asset] of draft.assets) markdown = fillToken(markdown, key, await render(asset))

  const featuredUrl = post.jetpack_featured_media_url
  const featured = featuredUrl
    ? await saveImage(featuredUrl, slug, 0).catch((e: Error) => void exceptions.push({ kind: 'featured-image' as Omission['kind'], id: featuredUrl, reason: e.message }))
    : undefined
  const slugs = post.categories.map((id) => categories.get(id)).filter((s): s is string => !!s)
  const yoast = post.yoast_head_json ?? {}
  const frontmatter = {
    title: decode(post.title.rendered),
    description: yoast.description ?? summary(decode(post.excerpt.rendered).replace(/\s*\[…\]$/, '')),
    // one Post has its slug as its search title; the page then falls back to the real title
    seoTitle: yoast.title === slug ? undefined : yoast.title,
    date: `${post.date_gmt}Z`,
    modified: `${post.modified_gmt}Z`,
    topic: topicForCategories(slugs),
    image: featured?.src,
    legacyId: post.id,
    legacyCategories: slugs,
  }
  const yaml = Object.entries(frontmatter)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
    .join('\n')

  const out = path.join(STAGING, POSTS, `${slug}.mdx`)
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, `---\n${yaml}\n---\n\n${markdown.replace(/\n{3,}(?![^`]*```)/g, '\n\n').trim()}\n`)

  const { contents, problems } = inspect(out, path.join(STAGING, 'public'))
  const manifest: Manifest = { slug, legacyId: post.id, sourceHash: sha256(html), source: { ...source, words: undefined } as Manifest['source'], published: contents, exceptions }
  const file = path.join(STAGING, MANIFESTS, `${slug}.json`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(manifest, null, 1)}\n`)

  const sourceWords = source.words
  const lost = missingWords(sourceWords, fs.readFileSync(out, 'utf8'))
  const stars = (t: string) => t.split('**').length
  if (stars(proseOf(out)) > stars(sourceWords.join(' ') + html)) problems.push('unrendered ** in the text')
  return [
    ...problems,
    ...reconcile(manifest),
    ...draft.warnings,
    ...exceptions.filter((e) => /^unavailable/.test(e.reason) || e.kind === 'locked' || (e.kind as string) === 'featured-image').map((e) => `${e.kind} ${e.id}: ${e.reason}`),
    ...(lost.length > Math.max(8, sourceWords.length * 0.01) ? [`${lost.length} words lost: ${lost.slice(0, 20).join(' ')}`] : []),
    ...(sourceWords.length < 100 ? [`thin: ${sourceWords.length} words in the source`] : []),
  ]
}

function publish(slugs: string[], force: boolean) {
  for (const slug of slugs) {
    const pairs = [
      [`${POSTS}/${slug}.mdx`, `${POSTS}/${slug}.mdx`],
      [`${MANIFESTS}/${slug}.json`, `${MANIFESTS}/${slug}.json`],
      [`public/blog/${slug}`, `public/blog/${slug}`],
    ]
    if (!fs.existsSync(path.join(STAGING, pairs[0][0]))) throw new Error(`${slug} is not in staging`)
    if (!force && fs.existsSync(path.join(ROOT, pairs[0][1]))) throw new Error(`${slug} is already published; diff it first, then use --force`)
    fs.rmSync(path.join(ROOT, `public/blog/${slug}`), { recursive: true, force: true })
    for (const [from, to] of pairs) {
      if (!fs.existsSync(path.join(STAGING, from))) continue
      fs.mkdirSync(path.dirname(path.join(ROOT, to)), { recursive: true })
      fs.cpSync(path.join(STAGING, from), path.join(ROOT, to), { recursive: true })
    }
    console.log(`published ${slug}`)
  }
}

async function main() {
  const args = process.argv.slice(2)
  const slugs = args.filter((a) => !a.startsWith('--'))
  if (args.includes('--publish')) return publish(slugs, args.includes('--force'))

  const posts = loadPosts()
  const categories = loadCategories()
  const done = new Set(fs.readdirSync(path.join(ROOT, POSTS)).map((f) => f.replace(/\.mdx$/, '')))
  const chosen = args.includes('--all') ? posts.filter((p) => !done.has(p.slug)) : posts.filter((p) => slugs.includes(p.slug))
  const unknown = slugs.filter((s) => !posts.some((p) => p.slug === s))
  if (!chosen.length || unknown.length) throw new Error(unknown.length ? `not in the Archive: ${unknown.join(', ')}` : 'name at least one slug, or use --all')

  const report: Record<string, string[]> = {}
  const queue = [...chosen]
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let post = queue.shift(); post; post = queue.shift()) {
        report[post.slug] = await convert(post, categories).catch((e: Error) => [`CRASH ${e.stack?.split('\n').slice(0, 3).join(' ')}`])
      }
    })
  )
  fs.writeFileSync(path.join(STAGING, 'report.json'), JSON.stringify(report, null, 1))
  const flagged = Object.entries(report).filter(([, w]) => w.length)
  if (chosen.length <= 20) for (const [slug, w] of flagged) console.log(`${slug}\n  ${w.join('\n  ')}`)
  console.log(`${chosen.length} converted, ${chosen.length - flagged.length} clean, ${flagged.length} with warnings (.migration/staging/report.json)`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
