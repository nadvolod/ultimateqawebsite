import type { Post } from '@/types'

/**
 * Search canonicals stay on the apex while this app is still served from home.ultimateqa.com.
 * WordPress still answers most ultimateqa.com paths, so a second host must not become a second index.
 * See docs/adr/0004-apex-canonicals-while-on-subdomain.md.
 */
export const CANONICAL_ORIGIN = 'https://ultimateqa.com'

/**
 * Host that actually serves this deployment. Sitemap <loc> values have to use it:
 * a sitemap may only list URLs on its own host. Override with NEXT_PUBLIC_SERVE_ORIGIN
 * at apex cutover (Phase 3), when this becomes https://ultimateqa.com.
 */
export const SERVE_ORIGIN = serveOrigin(process.env.NEXT_PUBLIC_SERVE_ORIGIN)

function serveOrigin(value: string | undefined): string {
  if (!value) return 'https://home.ultimateqa.com'
  try {
    return new URL(value).origin
  } catch {
    return 'https://home.ultimateqa.com'
  }
}

/** Absolute canonical for a site path, with the trailing slash Legacy URLs use. */
export function canonicalUrl(path: string): string {
  if (path === '/' || path === '') return `${CANONICAL_ORIGIN}/`
  const withLead = path.startsWith('/') ? path : `/${path}`
  const withSlash = withLead.endsWith('/') ? withLead : `${withLead}/`
  return `${CANONICAL_ORIGIN}${withSlash}`
}

/** Same path on the host that serves the deployment. Used for sitemap locations, not for rel=canonical. */
export function serveUrl(path: string): string {
  if (path === '/' || path === '') return `${SERVE_ORIGIN}/`
  const withLead = path.startsWith('/') ? path : `/${path}`
  const withSlash = withLead.endsWith('/') ? withLead : `${withLead}/`
  return `${SERVE_ORIGIN}${withSlash}`
}

/** schema.org data for search engines and AI answer engines: the article, plus any event and FAQ. */
export function structuredData(post: Post) {
  const url = post.canonical ?? canonicalUrl(`/${post.slug}/`)
  const image = post.image ? `${CANONICAL_ORIGIN}${post.image}` : undefined
  const author = { '@type': 'Person', name: 'Nikolay Advolodkin', url: 'https://nikolayspeaks.com' }
  const graph: Record<string, unknown>[] = [
    {
      '@type': 'BlogPosting',
      headline: post.title,
      description: post.description,
      datePublished: post.date,
      ...(post.modified ? { dateModified: post.modified } : {}),
      url,
      mainEntityOfPage: url,
      author,
      publisher: { '@type': 'Organization', name: 'Ultimate QA', url: `${CANONICAL_ORIGIN}/` },
      ...(image ? { image } : {}),
    },
  ]
  if (post.event) {
    graph.push({
      '@type': 'Event',
      name: post.event.name,
      description: post.description,
      startDate: post.event.startDate,
      endDate: post.event.endDate,
      eventStatus: 'https://schema.org/EventScheduled',
      eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode',
      location: { '@type': 'VirtualLocation', url: post.event.ticketUrl },
      organizer: { '@type': 'Organization', name: post.event.organizer.name, url: post.event.organizer.url },
      performer: author,
      ...(image ? { image } : {}),
      offers: { '@type': 'Offer', url: post.event.ticketUrl, availability: 'https://schema.org/InStock' },
      url,
    })
  }
  if (post.faq?.length) {
    graph.push({
      '@type': 'FAQPage',
      url,
      mainEntity: post.faq.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })),
    })
  }
  return { '@context': 'https://schema.org', '@graph': graph }
}
