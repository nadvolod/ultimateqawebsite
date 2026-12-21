/**
 * Fails the build if a new Post breaks the SEO and AEO rule in CLAUDE.md.
 * Applies to Posts and drafts dated on or after SEO_RULE_SINCE that were written for this site
 * (no legacyId). Migrated Legacy Posts and Note My Life updates have their own checks.
 *
 *   npx tsx scripts/check-seo.ts
 */
import fs from 'node:fs'
import path from 'node:path'
import matter from 'gray-matter'

const SEO_RULE_SINCE = '2026-12-21'
const ROOT = path.resolve(__dirname, '..')
const DIRS = ['content/posts', 'content/drafts']
const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/
const BARE_DATE =
  /\b(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}(?!(st|nd|rd|th)?,? \d{4})\b/

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

function problems(data: Record<string, unknown>, body: string): string[] {
  const p: string[] = []
  const title = str(data.title)
  const description = str(data.description)
  if (title.length > 60) p.push(`title is ${title.length} characters; keep it to 60`)
  if (data.seoTitle && str(data.seoTitle).length > 60) p.push(`seoTitle is ${str(data.seoTitle).length} characters; keep it to 60`)
  if (description.length < 70 || description.length > 160) p.push(`description is ${description.length} characters; keep it between 70 and 160`)
  if (!str(data.image)) p.push('needs an image; it is also the share image')
  else if (!/\.(png|jpe?g)$/i.test(str(data.image))) p.push('image must be PNG or JPEG so LinkedIn and X show it')
  if (!str(data.imageAlt)) p.push('needs imageAlt')
  if ((body.match(/^## /gm) ?? []).length < 2) p.push('body needs at least two ## sections')
  if (/!\[\s*\]\(/.test(body) || /<(img|Figure)\b(?![^>]*\balt="[^"]+")[^>]*>/.test(body)) p.push('every image needs alt text')
  const first = body.trim().split(/\n\s*\n/)[0] ?? ''
  if (/^[#!<]/.test(first) || first.length < 80) p.push("open with a plain paragraph of at least 80 characters that answers the post's main question")
  const faq = Array.isArray(data.faq) ? (data.faq as Record<string, unknown>[]) : []
  if (faq.length < 3) p.push('needs at least three faq entries')
  for (const f of faq) {
    const q = str(f.question)
    const a = str(f.answer)
    if (!q || !a) p.push('every faq entry needs a question and an answer')
    else {
      if (!q.endsWith('?')) p.push(`faq question "${q}" should end with a question mark`)
      if (a.length > 320) p.push(`faq answer to "${q}" is ${a.length} characters; keep it to 320`)
    }
  }
  if (data.event !== undefined) {
    const e = data.event as Record<string, unknown>
    const o = (e.organizer ?? {}) as Record<string, unknown>
    for (const key of ['name', 'ticketUrl']) if (!str(e[key])) p.push(`event needs ${key}`)
    if (!str(o.name) || !str(o.url)) p.push('event needs organizer.name and organizer.url')
    for (const key of ['startDate', 'endDate']) if (!ISO_WITH_OFFSET.test(str(e[key]))) p.push(`event.${key} needs a time and a UTC offset`)
  }
  if (BARE_DATE.test([body, description, ...faq.map((f) => str(f.answer))].join(' '))) p.push('write every date with its year, e.g. January 16, 2027')
  return p
}

let checked = 0
const failures = DIRS.flatMap((dir) => {
  const full = path.join(ROOT, dir)
  if (!fs.existsSync(full)) return []
  return fs
    .readdirSync(full)
    .filter((file) => file.endsWith('.mdx'))
    .flatMap((file) => {
      const { data, content } = matter(fs.readFileSync(path.join(full, file), 'utf8'))
      if (data.legacyId || str(data.date).slice(0, 10) < SEO_RULE_SINCE) return []
      checked++
      return problems(data, content).map((problem) => `${dir}/${file}: ${problem}`)
    })
})

if (failures.length) {
  console.error(`SEO and AEO check failed (see CLAUDE.md):\n  ${failures.join('\n  ')}`)
  process.exit(1)
}
console.log(`SEO and AEO rule ok (${checked} checked)`)
