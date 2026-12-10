import { NextResponse, type NextRequest } from 'next/server'
import { practicePage } from '@/data/practice-pages'
import { canonicalUrl } from '@/lib/seo'

/**
 * Divi contact forms on Practice Pages POST back to the page URL; answer them the way WordPress did.
 * Every other document response advertises the apex canonical, including frozen Practice Page HTML
 * that cannot set a <link rel="canonical"> of its own. See ADR 0004.
 */
export function middleware(request: NextRequest) {
  const page = practicePage(request.nextUrl.pathname)
  if (request.method === 'POST' && page?.forms) {
    const url = request.nextUrl.clone()
    url.pathname = '/api/practice-form/'
    return NextResponse.rewrite(url)
  }

  const response = NextResponse.next()
  if (request.method === 'GET' || request.method === 'HEAD') {
    response.headers.set('Link', `<${canonicalUrl(request.nextUrl.pathname)}>; rel="canonical"`)
  }
  return response
}

export const config = {
  // Skip API routes and files with an extension (images, sitemap.xml, robots.txt).
  matcher: ['/((?!api/|_next/|.*\\..*).*)'],
}
