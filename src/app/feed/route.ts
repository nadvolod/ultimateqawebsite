import { getAllPosts } from '@/lib/posts'
import { canonicalUrl } from '@/lib/seo'

export const dynamic = 'force-static'

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** RSS at the address WordPress used, so existing feed readers keep working. */
export function GET() {
  const items = getAllPosts()
    .filter((p) => p.status !== 'draft')
    .slice(0, 20)
    .map((p) => {
      const url = canonicalUrl(`/${p.slug}/`)
      return `<item><title>${escape(p.title)}</title><link>${url}</link><guid isPermaLink="true">${url}</guid><pubDate>${new Date(p.date).toUTCString()}</pubDate><description>${escape(p.description)}</description></item>`
    })
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Ultimate QA</title><link>${canonicalUrl('/')}</link><description>Articles from Ultimate QA</description><language>en-US</language>${items.join('')}</channel></rss>`
  return new Response(xml, { headers: { 'content-type': 'application/rss+xml; charset=utf-8' } })
}
