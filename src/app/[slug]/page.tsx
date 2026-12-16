import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getAllPosts, getBlogEntries, getHeadings, getPost, getPostsByTopic, withOfferSlot } from '@/lib/posts'
import { getTopic } from '@/data/topics'
import { GOALS } from '@/data/goals'
import { selectCtas } from '@/data/ctas'
import type { Post } from '@/types'
import { ArticleView, type RelatedLink } from '@/components/blog/ArticleView'
import { canonicalUrl } from '@/lib/seo'
import { getPage, getPages } from '@/lib/pages'
import { PageView } from '@/components/PageView'

export const dynamicParams = false

export function generateStaticParams() {
  return [...getAllPosts(), ...getPages()].map((p) => ({ slug: p.slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const page = getPage(slug)
  if (page)
    return {
      title: { absolute: page.seoTitle ?? `${page.title} - Ultimate QA` },
      description: page.description,
      alternates: { canonical: canonicalUrl(`/${slug}/`) },
      robots: page.status === 'draft' ? { index: false, follow: false } : undefined,
    }
  const post = getPost(slug)
  if (!post) return {}
  const url = canonicalUrl(`/${post.slug}/`)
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
      images: post.image ? [post.image] : undefined,
    },
    twitter: {
      card: 'summary_large_image',
      title: post.title,
      description: post.description,
    },
  }
}

/** Blog Posts link to more of the Blog (same Goal first); library Posts to the same Topic. */
function readNext(post: Post): RelatedLink[] {
  if (post.topic) {
    const topic = getTopic(post.topic)
    return getPostsByTopic(post.topic)
      .filter((p) => p.slug !== post.slug)
      .slice(0, 3)
      .map((p) => ({ href: `/${p.slug}/`, label: topic.name, title: p.title }))
  }
  const others = getBlogEntries().filter((e) => e.slug !== post.slug)
  return [...others.filter((e) => e.goal === post.goal), ...others.filter((e) => e.goal !== post.goal)].slice(0, 3).map((e) => ({
    href: `/${e.slug}/`,
    label: GOALS.find((g) => g.id === e.goal)!.name,
    title: e.title,
  }))
}

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const page = getPage(slug)
  if (page) return <PageView page={page} />
  const post = getPost(slug)
  if (!post) notFound()

  const headings = getHeadings(post.body)
  const ctas = selectCtas(post)
  return (
    <ArticleView
      post={post}
      headings={headings}
      body={withOfferSlot(post.body)}
      midPost={ctas.midPost}
      endCta={ctas.end}
      related={readNext(post)}
    />
  )
}
