import type { MetadataRoute } from 'next'
import { PRACTICE_PAGES } from '@/data/practice-pages'
import { TOPICS } from '@/data/topics'
import { getPages } from '@/lib/pages'
import { getAllPosts, getNoteMyLifePosts } from '@/lib/posts'
import { serveUrl } from '@/lib/seo'

/** Locations use the serving host. rel=canonical on each page is the apex. See ADR 0004. */
export default function sitemap(): MetadataRoute.Sitemap {
  const published = [...getAllPosts(), ...getNoteMyLifePosts()].filter((p) => p.status !== 'draft')
  const lastModified = new Map(
    published.map((post) => {
      const path = post.section === 'note-my-life' ? `/blog/note-my-life/${post.slug}/` : `/${post.slug}/`
      return [path, post.modified ?? post.date] as const
    })
  )
  const pages = getPages().filter((p) => p.status !== 'draft')
  pages.forEach((p) => lastModified.set(`/${p.slug}/`, p.modified))
  const paths = [
    '/',
    '/blog/',
    '/blog/note-my-life/',
    '/library/',
    ...pages.map((page) => `/${page.slug}/`),
    ...PRACTICE_PAGES.map((page) => page.path),
    ...TOPICS.map((topic) => `/library/topic/${topic.slug}/`),
    ...published.map((post) => (post.section === 'note-my-life' ? `/blog/note-my-life/${post.slug}/` : `/${post.slug}/`)),
  ]

  return paths.map((path) => {
    const stamp = lastModified.get(path)
    return { url: serveUrl(path), lastModified: stamp ? new Date(stamp) : undefined }
  })
}
