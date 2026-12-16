import attachments from '@/data/legacy/attachments.json'
import posts from '@/data/legacy/posts.json'
import map from '@/data/legacy/redirects.json'
import { explicitTopicForCategory } from '@/data/topics'

/**
 * Where a Legacy URL goes when this site does not serve it directly (ADR 0001).
 *
 * - redirects.json     reviewed decisions: exact path → destination (a path here, or a URL on EXTERNAL_HOSTS),
 *                      and paths that are gone for good (410). `waiting` holds redirects WordPress already does whose
 *                      destination is not migrated yet; `npm run migrate:routes` turns them on once it is.
 * - posts.json         WordPress post id → slug, for migrated Posts only (written by check-legacy-routes.ts --write)
 * - attachments.json   parent slug → its attachment page slugs, from the Archive's sitemaps
 *
 * Anything without an explicit answer returns null and falls through to Next.js, which serves it or 404s.
 */
export type LegacyResult = { status: 308; to: string } | { status: 410 } | null

// Maps, not objects: the keys come from the URL, and `constructor` or `__proto__` must not match anything
const redirects = new Map(Object.entries(map.redirects as Record<string, string>))
const gone = new Set(map.gone as string[])
const postById = new Map(Object.entries(posts as Record<string, string>))
const migrated = new Set(postById.values())
const attachmentsOf = new Map(Object.entries(attachments as Record<string, string[]>))

const to = (destination: string): LegacyResult => ({ status: 308, to: redirects.get(destination) ?? destination })

function decode(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

export function resolveLegacy(pathname: string, query: URLSearchParams): LegacyResult {
  const path = decode(pathname.endsWith('/') ? pathname : `${pathname}/`)
  const reviewed = redirects.get(path)
  if (reviewed) return { status: 308, to: reviewed }
  if (gone.has(path)) return { status: 410 }

  if (path === '/') {
    const slug = postById.get(query.get('p') ?? '') ?? postById.get(query.get('page_id') ?? '')
    return slug ? to(`/${slug}/`) : null
  }

  const topicPage = path.match(/^\/blog\/topic\/([\w-]+)\/$/)
  if (topicPage) return to(`/library/topic/${topicPage[1]}/`)

  // /category/parent/child/page/2/ and /category/child/feed/ all mean the child category
  const category = path.match(/^\/category\/(?:[\w-]+\/)*?([\w-]+)\/(?:page\/\d+\/|feed\/)?$/)
  const topic = category && explicitTopicForCategory(category[1])
  if (topic) return to(`/library/topic/${topic}/`)

  const nested = path.match(/^\/([^/]+)\/([^/]+)\/$/)
  if (nested) {
    const [, parent, child] = nested
    const known = child === 'amp' || child === 'feed' || attachmentsOf.get(parent)?.includes(child)
    if (known && (migrated.has(parent) || redirects.has(`/${parent}/`))) return to(`/${parent}/`)
  }
  return null
}

/** The only other sites a Legacy URL may redirect to (some old course and landing pages moved there). */
export const EXTERNAL_HOSTS = ['academy.ultimateqa.com', 'courses.ultimateqa.com', 'nikolayspeaks.com']

/** Query parameters that only identified a WordPress post, and mean nothing once resolved. */
export const LEGACY_PARAMS = ['p', 'page_id', 'preview', 'preview_id']
