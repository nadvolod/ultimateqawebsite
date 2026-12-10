import type { Metadata } from 'next'
import Link from 'next/link'
import { getNoteMyLifePosts } from '@/lib/posts'
import { PostList } from '@/components/blog/PostList'
import { canonicalUrl } from '@/lib/seo'
import { noteMyLifeUrl } from '@/lib/notemylife'

const title = 'Note My Life updates - Ultimate QA'
const description =
  'Product updates for Note My Life, Nikolay Advolodkin\'s app for capturing a life lesson so you never learn the same one twice.'

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: canonicalUrl('/blog/note-my-life/') },
  openGraph: { url: canonicalUrl('/blog/note-my-life/'), title, description },
}

export default function NoteMyLifePage() {
  const posts = getNoteMyLifePosts()
  return (
    <div className="bg-white">
      <header className="mx-auto max-w-5xl px-4 pb-6 pt-16 sm:px-6 sm:pt-20 lg:px-8">
        <p className="text-sm font-semibold text-uqa-purple">
          <Link href="/blog/" className="hover:text-uqa-deep-blue">
            Blog
          </Link>
        </p>
        <h1 className="mt-3 font-display text-[clamp(2.5rem,6vw,4.5rem)] font-extrabold leading-[0.98] tracking-[-0.03em] text-uqa-ink">
          Note My Life
        </h1>
        <p className="mt-5 max-w-2xl text-xl leading-relaxed text-uqa-slate">{description}</p>
        <p className="mt-4 text-[15px] text-[#5b6272]">
          The app is at{' '}
          <a href={noteMyLifeUrl('/')} className="font-semibold text-uqa-deep-blue hover:text-uqa-purple" target="_blank" rel="noopener noreferrer">
            notemylife.com
          </a>
          . These notes are the user-facing launches, written up for the UltimateQA blog.
        </p>
      </header>
      <div className="mx-auto max-w-5xl px-4 pb-24 sm:px-6 lg:px-8">
        {posts.length === 0 ? (
          <p className="mt-10 text-lg text-uqa-slate">No updates published yet.</p>
        ) : (
          <PostList posts={posts} hrefFor={(post) => `/blog/note-my-life/${post.slug}/`} />
        )}
      </div>
    </div>
  )
}
