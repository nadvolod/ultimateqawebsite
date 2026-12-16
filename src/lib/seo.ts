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
