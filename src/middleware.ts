import { NextResponse, type NextRequest } from 'next/server'
import { practicePage } from '@/data/practice-pages'
import { LEGACY_PARAMS, resolveLegacy } from '@/lib/legacy'
import { canonicalUrl } from '@/lib/seo'

/**
 * - Divi contact forms on Practice Pages POST back to the page URL; answer them the way WordPress did.
 * - Legacy URLs go straight to their destination. The trailing slash is added here rather than by Next.js
 *   (skipTrailingSlashRedirect), so an old URL without one still takes a single redirect.
 * - Every other document advertises the apex canonical, including frozen Practice Page HTML that cannot set a
 *   <link rel="canonical"> of its own. See ADR 0004.
 */
export function middleware(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl
  const page = practicePage(pathname)
  if (request.method === 'POST' && page?.forms) {
    const url = request.nextUrl.clone()
    url.pathname = '/api/practice-form/'
    return NextResponse.rewrite(url)
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return NextResponse.next()

  const legacy = page ? null : resolveLegacy(pathname, searchParams)
  if (legacy?.status === 410) return new NextResponse('This page has been removed.', { status: 410, headers: { 'content-type': 'text/plain; charset=utf-8' } })
  if (legacy || !pathname.endsWith('/')) {
    const url = new URL(request.nextUrl.href)
    if (legacy?.to.startsWith('https://')) return NextResponse.redirect(legacy.to, 308)
    if (legacy) {
      url.pathname = legacy.to
      LEGACY_PARAMS.forEach((name) => url.searchParams.delete(name))
    } else url.pathname = `${pathname}/`
    return NextResponse.redirect(url, 308)
  }

  const response = NextResponse.next()
  response.headers.set('Link', `<${canonicalUrl(pathname)}>; rel="canonical"`)
  return response
}

export const config = {
  // Skip API routes and files with an extension (images, sitemap.xml, robots.txt).
  matcher: ['/((?!api/|_next/|.*\\..*).*)'],
}
