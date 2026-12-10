import type { MetadataRoute } from 'next'
import { CANONICAL_ORIGIN, SERVE_ORIGIN } from '@/lib/seo'

/**
 * Allow crawling so Google can read rel=canonical. Do not noindex this host:
 * a noindex page drops the canonical signal. The sitemap lists this host's URLs;
 * each HTML page canonicalizes to https://ultimateqa.com/<path>/.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: '/api/' },
    sitemap: `${SERVE_ORIGIN}/sitemap.xml`,
    host: CANONICAL_ORIGIN,
  }
}
