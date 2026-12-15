/**
 * Counts what a Legacy Post contains, using plain pattern matching on the original HTML. Deliberately shares no
 * parsing with the converter, so a bug there shows up as a mismatch instead of being repeated here.
 */
import type { Manifest } from '../../lib-mdx'

export function readSource(html: string): Manifest['source'] & { words: string[] } {
  const text = html.replace(/<!--[\s\S]*?-->/g, '')
  const frames = [...text.matchAll(/<iframe\b[^>]*>/gi)].map((m) => m[0])
  const bare = [...text.matchAll(/wp-block-embed__wrapper[^>]*>\s*(https?:\/\/[^\s<]+)\s*</g)].map((m) => m[1])
  const ids = (re: RegExp) => [...frames, ...bare].flatMap((f) => f.match(re)?.[1] ?? [])
  const gists = [...text.matchAll(/<script\b[^>]*gist\.github\.com\/(?:[\w-]+\/)?([0-9a-f]{20,})/gi)].map((m) => m[1])
  bare.forEach((u) => gists.push(...(u.match(/gist\.github\.com\/(?:[\w-]+\/)?([0-9a-f]{20,})/)?.slice(1) ?? [])))
  const brCode = [...text.replace(/<pre\b[\s\S]*?<\/pre>/gi, '').matchAll(/<code\b[^>]*>([\s\S]*?)<\/code>/gi)].filter((m) => /<br/i.test(m[1]))
  return {
    youtube: ids(/(?:youtube(?:-nocookie)?\.com\/(?:embed\/(?!videoseries)|watch\?v=|shorts\/)|youtu\.be\/)([\w-]{11})/),
    giphy: ids(/giphy\.com\/(?:embed|media|gifs)\/(?:[\w-]*-)?([A-Za-z0-9]+)/),
    gists: Object.fromEntries(gists.map((id) => [id, []])),
    images: (text.match(/<img\b(?![^>]*s\.w\.org\/images\/core\/emoji)/gi)?.length ?? 0) + (text.match(/\[et_pb_image\b[^\]]*\bsrc=/g)?.length ?? 0),
    code: (text.match(/<pre\b/gi)?.length ?? 0) + brCode.length,
    words: wordsOf(
      text
        .replace(/<(script|style|noscript|form|button)\b[\s\S]*?<\/\1>/gi, ' ')
        .replace(/\[\/?(?:et_pb_|su_button|toc)[^\]]*\]/g, ' ')
        .replace(/(wp-block-embed__wrapper[^>]*>)\s*https?:[^<]*/g, '$1')
        .replace(/<[^>]+>/g, ' ')
    ),
  }
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', hellip: '…' }

export function wordsOf(text: string): string[] {
  const decode = (t: string) =>
    t.replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&(\w+);/g, (m, n) => NAMED[n] ?? m)
  return decode(decode(text)).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
}
