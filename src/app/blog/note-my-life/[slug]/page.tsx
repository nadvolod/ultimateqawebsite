import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getHeadings, getNoteMyLifePost, getNoteMyLifePosts, splitBody } from '@/lib/posts'
import { selectCtas } from '@/data/ctas'
import { ArticleView } from '@/components/blog/ArticleView'
import { canonicalUrl } from '@/lib/seo'

export const dynamicParams = false

export function generateStaticParams() {
  return getNoteMyLifePosts().map((post) => ({ slug: post.slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const post = getNoteMyLifePost((await params).slug)
  if (!post) return {}
  const url = canonicalUrl(`/blog/note-my-life/${post.slug}/`)
  return {
    title: { absolute: post.seoTitle ?? `${post.title} - Ultimate QA` },
    description: post.description,
    alternates: { canonical: url },
    robots: post.status === 'draft' ? { index: false, follow: false } : undefined,
    openGraph: {
      type: 'article',
      url,
      title: post.title,
      description: post.description,
      publishedTime: post.date,
      modifiedTime: post.modified,
    },
  }
}

export default async function NoteMyLifePostPage({ params }: { params: Promise<{ slug: string }> }) {
  const post = getNoteMyLifePost((await params).slug)
  if (!post) notFound()
  const ctas = selectCtas(post)
  const [beforeOffer, afterOffer] = splitBody(post.body)
  const related = getNoteMyLifePosts()
    .filter((other) => other.slug !== post.slug)
    .slice(0, 3)
    .map((other) => ({ href: `/blog/note-my-life/${other.slug}/`, label: 'Note My Life', title: other.title }))

  return (
    <ArticleView
      post={post}
      headings={getHeadings(post.body)}
      beforeOffer={beforeOffer}
      afterOffer={afterOffer}
      midPost={ctas.midPost}
      endCta={ctas.end}
      related={related}
    />
  )
}
