import type { Metadata } from 'next'
import { getBlogEntries, getLibraryPosts, getNoteMyLifePosts } from '@/lib/posts'
import { getTopic } from '@/data/topics'
import { Magazine } from '@/components/blog/Magazine'
import { canonicalUrl } from '@/lib/seo'

const description = 'Plain-English ideas for business owners: where AI wins you customers, saves your team hours and lifts sales.'

export const metadata: Metadata = {
  title: { absolute: 'Make more money with AI - Ultimate QA Blog' },
  description,
  alternates: { canonical: canonicalUrl('/blog/') },
  openGraph: { url: canonicalUrl('/blog/'), title: 'Make more money with AI - Ultimate QA Blog', description },
}

export default function BlogPage() {
  const entries = getBlogEntries()
  const listed = new Set(entries.map((e) => e.slug))
  const libraryPosts = getLibraryPosts()
  const library = libraryPosts.map((p) => ({ slug: p.slug, title: p.title, topicName: getTopic(p.topic!).name }))
  // Bridge Posts are already on the magazine. The rest of the published library still has to be on /blog/
  // so production is not limited to the six cross-listed posts.
  const morePublished = libraryPosts
    .filter((p) => p.status !== 'draft' && !listed.has(p.slug))
    .map((p) => ({ slug: p.slug, title: p.title, dek: p.description, kicker: getTopic(p.topic!).name }))
  const noteMyLife = getNoteMyLifePosts().map((p) => ({
    slug: p.slug,
    title: p.title,
    dek: p.description,
    date: p.date,
  }))
  return <Magazine entries={entries} library={library} morePublished={morePublished} noteMyLife={noteMyLife} />
}
