import type { SitePage } from '@/lib/pages'
import { PostBody } from '@/components/blog/PostBody'
import { DraftBadge } from '@/components/blog/DraftBadge'

/** Business pages: the article typography without a byline, table of contents or Offers. */
export function PageView({ page }: { page: SitePage }) {
  return (
    <article className="bg-white">
      <div className="mx-auto max-w-[680px] px-4 py-14 sm:px-6 lg:px-0">
        {page.status === 'draft' && <DraftBadge className="mb-4" />}
        <h1 className="text-balance font-display text-[clamp(2.25rem,5.5vw,3.75rem)] font-extrabold leading-[1.02] tracking-[-0.025em] text-uqa-ink">
          {page.title}
        </h1>
        <div className="prose-post mt-8">
          <PostBody source={page.body} />
        </div>
      </div>
    </article>
  )
}
