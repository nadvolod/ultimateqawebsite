import fs from 'node:fs'
import path from 'node:path'
import matter from 'gray-matter'
import { SHOW_DRAFTS } from '@/lib/posts'

/** Business pages (/consulting/, /about/…) moved from the Legacy Site at the same address. They are not Posts. */
export interface SitePage {
  slug: string
  title: string
  description: string
  seoTitle?: string
  modified: string
  status?: 'draft'
  body: string
}

const DIR = path.join(process.cwd(), 'content/pages')

/** Drafts follow the same rule as draft Posts: local builds and previews only. */
export function getPages(): SitePage[] {
  if (!fs.existsSync(DIR)) return []
  return fs
    .readdirSync(DIR)
    .filter((f) => f.endsWith('.mdx'))
    .map((file) => {
      const { data, content } = matter(fs.readFileSync(path.join(DIR, file), 'utf8'))
      return { ...(data as Omit<SitePage, 'slug' | 'body'>), slug: file.replace(/\.mdx$/, ''), body: content }
    })
    .filter((p) => p.status !== 'draft' || SHOW_DRAFTS)
}

export const getPage = (slug: string) => getPages().find((p) => p.slug === slug)
