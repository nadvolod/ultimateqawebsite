/**
 * Legacy Post HTML → MDX, with no I/O. Anything that is not prose (code, images, embeds, anchors) leaves the
 * HTML as an opaque token before Markdown conversion and is rendered back in afterwards, so neither Turndown
 * nor MDX escaping can touch it. Whatever is dropped on purpose is reported in `omissions`.
 */
// @ts-expect-error: ships ambient types only
import domino from '@mixmark-io/domino'
import GithubSlugger from 'github-slugger'
import TurndownService from 'turndown'
// @ts-expect-error: no types published
import { gfm } from 'turndown-plugin-gfm'
import { explicitTopicForCategory } from '../../../src/data/topics'

export type Asset =
  | { kind: 'image'; url: string; alt: string; caption?: string; href?: string }
  | { kind: 'gist'; id: string; file?: string }
  | { kind: 'code'; code: string; lang: string }
  | { kind: 'mdx'; mdx: string }
  | { kind: 'anchor'; id: string }

export interface Omission {
  kind: 'image' | 'embed' | 'form' | 'locked' | 'gist' | 'link'
  id: string
  reason: string
}

export interface Draft {
  markdown: string
  assets: Map<string, Asset>
  omissions: Omission[]
  warnings: string[]
}

export const LEGACY_ORIGIN = /^(?:https?:)?\/\/(?:www\.)?(?:ultimateqa\.com|ultimateqa(?:\.staging)?\.wpmudev\.host)(?=[/?#]|$)/i
const ENLIGHTER_LANGS: Record<string, string> = { generic: 'text', raw: 'text', shell: 'bash', js: 'javascript', ts: 'typescript', 'c#': 'csharp' }
/** Some code was escaped twice, so WordPress showed readers `&lt;div&gt;`. Undo that only when no real tag survives. */
const unescapeTwice = (code: string) =>
  /&(lt|gt);/.test(code) && !/<[a-z/!]/i.test(code) ? code.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&') : code
const INLINE = new Set(['A', 'ABBR', 'B', 'CITE', 'CODE', 'DEL', 'EM', 'FONT', 'I', 'KBD', 'MARK', 'S', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'U'])
const HEADING = /^H[1-6]$/
/** Private-use characters: cannot occur in the source and mean nothing to Turndown or MDX. */
const OPEN = '\uE000'
const CLOSE = '\uE001'
const PIPE = '\uE002'
export const TOKEN = new RegExp(`${OPEN}(\\d+)${CLOSE}`)

/** Quote a JSX string attribute. JSX has no backslash escapes, only entities. */
export const jsxAttr = (value: string) =>
  `"${value.replace(/\s+/g, ' ').trim().replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/\{/g, '&#123;').replace(/\}/g, '&#125;')}"`

export function youtubeEmbed(url: string): { id: string; start?: string } | null {
  const u = safeDecode(url).replace(/&amp;/g, '&')
  const id = u.match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/(?!videoseries)|shorts\/|live\/)|youtu\.be\/)([\w-]{11})(?![\w-])/)?.[1]
  return id ? { id, start: u.match(/[?&](?:start|t)=(\d+)/)?.[1] } : null
}

export const giphyId = (url: string) => url.match(/giphy\.com\/(?:embed|media|gifs)\/(?:[\w-]*-)?([A-Za-z0-9]+)/)?.[1]
export const gistRef = (url: string) => {
  const id = url.match(/gist\.github\.com\/(?:[\w-]+\/)?([0-9a-f]{20,})/)?.[1]
  return id ? { id, file: url.match(/[?&]file=([^&#]+)/)?.[1] } : null
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** Lazy-load plugins park the real URL in data-* and leave `about:blank` or a data: URI in `src`. */
export function realSrc(el: Element): string {
  const names = ['data-src', 'data-lazy-src', 'data-litespeed-src', 'src']
  return names.map((n) => el.getAttribute(n)?.trim()).find((v) => v && !/^(data:|about:)/i.test(v)) ?? ''
}

/** The largest version on offer, without Jetpack's proxy or WordPress's resize suffix query. */
export function realImageUrl(img: Element): string {
  const srcset = ['data-srcset', 'data-lazy-srcset', 'srcset'].map((n) => img.getAttribute(n)).find((v) => v && !v.startsWith('data:'))
  const widest = (srcset ?? '')
    .split(/,\s+/)
    .map((s) => s.trim().split(/\s+/))
    .map(([url, w]) => ({ url, w: parseInt(w) || 0 }))
    .sort((a, b) => b.w - a.w)[0]
  const src = realSrc(img)
  const srcWidth = Number(src.match(/-(\d+)x\d+\.\w+(?:$|\?)/)?.[1] ?? Infinity)
  let url = img.getAttribute('data-orig-file') || (src && (!widest?.url || srcWidth >= widest.w) ? src : widest?.url) || src
  const proxied = url.match(/^https?:\/\/i\d\.wp\.com\/([^?]+)/)
  if (proxied) url = `https://${proxied[1]}`
  if (url.startsWith('//')) url = `https:${url}`
  if (url.startsWith('/')) url = `https://ultimateqa.com${url}`
  url = url.replace(LEGACY_ORIGIN, 'https://ultimateqa.com')
  return url.includes('ultimateqa.com/wp-content/uploads/') ? url.split('?')[0] : url
}

// ---------------------------------------------------------------- shortcodes WordPress never rendered

function expandShortcodes(html: string): string {
  return html
    .split(/(<(pre|code|script)\b[\s\S]*?<\/\2>)/i)
    .filter((_, i) => i % 3 !== 2)
    .map((part, i) =>
      i % 2
        ? part
        : part.replace(/\[(\/?)(et_pb_\w+|su_button|toc|no_toc)\b([^\]]*)\]/gi, (_m, close: string, name: string, rawAttrs: string) => {
            const attrs = rawAttrs.replace(/&#(?:8220|8221|8243|34);|&quot;|[“”″]/g, '"')
            const attr = (n: string) => attrs.match(new RegExp(`\\b${n}="([^"]*)"`))?.[1] ?? ''
            if (name === 'su_button') return close ? '</a>' : `<a href="${attr('url')}">`
            if (close) return '\n'
            const anchor = attr('module_id') ? `<span id="${attr('module_id')}"></span>` : ''
            if (name === 'et_pb_image' && attr('src')) return `${anchor}<img src="${attr('src')}" alt="${attr('alt')}">`
            if (name === 'et_pb_tab' && attr('title')) return `${anchor}<p><strong>${attr('title')}</strong></p>`
            return `\n${anchor}`
          })
    )
    .join('')
}

// ---------------------------------------------------------------- conversion

export function htmlToMdx(source: string, slug: string): Draft {
  const assets = new Map<string, Asset>()
  const omissions: Omission[] = []
  const warnings: string[] = []
  const doc = domino.createDocument(`<!doctype html><body><div id="migration-root">${expandShortcodes(source)}</div></body>`)
  const root = doc.getElementById('migration-root') as HTMLElement
  const all = (selector: string, from: Element = root) => Array.from(from.querySelectorAll(selector)) as HTMLElement[]
  const attached = (el: Element) => root.contains(el)
  const lastAfter = new Map<Element, Element>()

  const tokenText = (asset: Asset) => {
    const n = assets.size
    assets.set(String(n), asset)
    return `${OPEN}${n}${CLOSE}`
  }

  /** Swap `el` for a block token, lifting it out of links, emphasis and headings that cannot contain blocks. */
  function replaceWithToken(el: Element, asset: Asset) {
    const block = doc.createElement('div')
    block.textContent = tokenText(asset)
    let outer: Element | null = null
    for (let p = el.parentElement; p && p !== root && (INLINE.has(p.nodeName) || HEADING.test(p.nodeName)); p = p.parentElement) outer = p
    if (!outer) {
      el.parentNode!.replaceChild(block, el)
      return
    }
    el.parentNode!.removeChild(el)
    const after = lastAfter.get(outer) ?? outer
    after.parentNode!.insertBefore(block, after.nextSibling)
    lastAfter.set(outer, block)
  }

  const remove = (el: Element) => el.parentNode?.removeChild(el)
  const unwrap = (el: Element) => {
    while (el.firstChild) el.parentNode!.insertBefore(el.firstChild, el)
    remove(el)
  }

  // -- plugin chrome
  for (const el of all('[class*="tve_lead_lock"]'))
    if (attached(el)) {
      if (/tve_lead_lock(ed_content)?\b|tve_lead_lock_shortcode/.test(el.className)) {
        omissions.push({ kind: 'locked', id: String(omissions.length), reason: 'Thrive Leads sign-up gate; any gated text is only in the database' })
      }
      remove(el)
    }
  for (const el of all('.wpforms-container, form')) {
    if (!attached(el)) continue
    omissions.push({ kind: 'form', id: el.getAttribute('id') ?? 'form', reason: 'WordPress form plugin; the site has its own CTAs' })
    for (const img of all('img', el)) omissions.push({ kind: 'image', id: realImageUrl(img), reason: 'part of a form' })
    remove(el)
  }
  for (const el of all('.wpulike, [class*="tl-placeholder"], noscript, style, meta, link, input, textarea, select, button')) if (attached(el)) remove(el)
  for (const el of all('.bctt-click-to-tweet')) {
    const quote = doc.createElement('blockquote')
    quote.textContent = (el.querySelector('.bctt-ctt-text') ?? el).textContent!.trim()
    el.parentNode!.replaceChild(quote, el)
  }

  // -- code
  for (const el of all('pre')) {
    for (const br of all('br', el)) br.parentNode!.replaceChild(doc.createTextNode('\n'), br)
    const raw = (el.getAttribute('data-enlighter-language') ?? el.querySelector('code')?.getAttribute('class')?.match(/lang(?:uage)?-([\w+#-]+)/)?.[1] ?? '').toLowerCase()
    replaceWithToken(el, { kind: 'code', code: unescapeTwice(el.textContent!.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').replace(/^\n+|\s+$/g, '')), lang: ENLIGHTER_LANGS[raw] ?? raw })
  }
  for (const el of all('code')) {
    if (!el.querySelector('br') || !attached(el)) continue
    for (const br of all('br', el)) br.parentNode!.replaceChild(doc.createTextNode('\n'), br)
    replaceWithToken(el, { kind: 'code', code: el.textContent!.replace(/\r\n?/g, '\n').replace(/\n\n/g, '\n').replace(/\u00a0/g, ' ').trim(), lang: '' })
  }

  // -- embeds
  const embed = (el: Element, url: string, title: string) => {
    const yt = youtubeEmbed(url)
    const gist = gistRef(url)
    const giphy = /giphy\.com/.test(url) ? giphyId(url) : undefined
    if (yt) {
      const label = title && title !== 'YouTube video player' ? ` title=${jsxAttr(title)}` : ''
      replaceWithToken(el, { kind: 'mdx', mdx: `<YouTube id="${yt.id}"${yt.start ? ` start="${yt.start}"` : ''}${label} />` })
    } else if (gist) replaceWithToken(el, { kind: 'gist', ...gist })
    else if (giphy) replaceWithToken(el, { kind: 'mdx', mdx: `<Giphy id="${giphy}" />` })
    else if (/amazon-adsystem\.com/.test(url)) {
      omissions.push({ kind: 'embed', id: url, reason: 'Amazon affiliate ad' })
      remove(el)
    } else if (LEGACY_ORIGIN.test(url) && /\/embed\/?(?:[?#]|$)/.test(url)) {
      omissions.push({ kind: 'embed', id: url, reason: 'WordPress post card; its link is kept as text' })
      remove(el)
    } else if (/^https?:\/\//.test(url)) {
      const a = doc.createElement('a')
      a.setAttribute('href', url)
      a.textContent = title || url
      const p = doc.createElement('p')
      p.appendChild(a)
      el.parentNode!.replaceChild(p, el)
    } else {
      omissions.push({ kind: 'embed', id: url || 'empty', reason: 'embed has no address' })
      remove(el)
    }
  }
  for (const el of all('script')) {
    if (!attached(el)) continue
    const src = realSrc(el)
    if (gistRef(src)) embed(el, src, '')
    else remove(el)
  }
  for (const el of all('iframe')) if (attached(el)) embed(el, realSrc(el), el.getAttribute('title') ?? '')
  for (const el of all('figure.wp-block-embed')) {
    const wrapper = el.querySelector('.wp-block-embed__wrapper') ?? el
    const url = wrapper.textContent!.trim()
    if (/^https?:\/\/\S+$/.test(url) && !wrapper.querySelector('a')) embed(wrapper, url, '')
  }
  for (const el of all('video')) {
    const url = realSrc(el) || (el.querySelector('source') ? realSrc(el.querySelector('source')!) : '')
    replaceWithToken(el, { kind: 'mdx', mdx: `[Watch the video](${safeHref(url)})` })
  }

  // -- images
  for (const img of all('img')) {
    if (!attached(img)) continue
    const url = realImageUrl(img)
    const alt = (img.getAttribute('alt') ?? '').trim()
    if (/s\.w\.org\/images\/core\/emoji/.test(url)) {
      img.parentNode!.replaceChild(doc.createTextNode(alt), img)
      continue
    }
    if (!url || /amazon-adsystem\.com/.test(url)) {
      omissions.push({ kind: 'image', id: url || 'empty', reason: url ? 'Amazon tracking pixel' : 'image has no address' })
      remove(img)
      continue
    }
    const figure = img.closest('figure, .wp-caption')
    const captionEl = figure && all('img', figure).length === 1 ? (figure.querySelector('figcaption, .wp-caption-text') as Element | null) : null
    const link = img.closest('a')?.getAttribute('href') ?? ''
    const href = link && !/\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(link) && !/attachment_id=/.test(link) ? legacyHref(link) : undefined
    const caption = captionEl?.textContent?.trim()
    if (captionEl) remove(captionEl)
    replaceWithToken(img, { kind: 'image', url, alt, caption: caption || undefined, href: href || undefined })
  }

  // -- fragments: keep any non-heading element that a link in this Post points at
  const wanted = new Set(
    all('a[href*="#"]').map((a) => {
      const [page, hash] = a.getAttribute('href')!.replace(LEGACY_ORIGIN, '').split('#')
      return !page || page.replace(/\//g, '') === slug ? safeDecode(hash) : ''
    })
  )
  const present = new Set(all('[id], a[name]').flatMap((el) => [el.getAttribute('id'), el.getAttribute('name')]))
  for (const a of all('a[href*="#"]')) {
    const [page, hash] = a.getAttribute('href')!.replace(LEGACY_ORIGIN, '').split('#')
    if (page && page.replace(/\//g, '') !== slug) continue
    const id = safeDecode(hash)
    if (!id || present.has(id)) continue
    // table-of-contents plugins made ids from heading text when the page was viewed
    const plain = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
    const heading = plain(id) && all('h1, h2, h3, h4, h5, h6').find((h) => plain(h.textContent!) === plain(id))
    if (heading) {
      const target = doc.createElement('span')
      target.setAttribute('id', id)
      heading.parentNode!.insertBefore(target, heading)
      present.add(id)
      continue
    }
    omissions.push({ kind: 'link', id: `#${id}`, reason: 'target does not exist on the Legacy page either' })
    unwrap(a)
  }
  for (const el of all('[id], a[name]')) {
    const id = el.getAttribute('id') ?? el.getAttribute('name')!
    if (!wanted.has(id) || HEADING.test(el.nodeName) || !/^[^\s"<>{}]+$/.test(id)) continue
    const marker = doc.createElement('span')
    el.parentNode!.insertBefore(marker, el)
    replaceWithToken(marker, { kind: 'anchor', id })
  }

  // -- tables: layout tables become plain blocks; data tables get a header row and single-line cells
  for (const table of all('table').reverse()) {
    if (!attached(table)) continue
    const rows = all('tr', table)
    const columns = Math.max(0, ...rows.map((r) => r.children.length))
    if (TOKEN.test(table.textContent!) || table.querySelector('table, h1, h2, h3, h4, h5, h6, ul, ol') || columns < 2) {
      const flat = doc.createElement('div')
      for (const cell of all('td, th', table)) {
        const block = doc.createElement('div')
        while (cell.firstChild) block.appendChild(cell.firstChild)
        flat.appendChild(block)
      }
      table.parentNode!.replaceChild(flat, table)
      continue
    }
    if (table.querySelector('[colspan]:not([colspan="1"]), [rowspan]:not([rowspan="1"])')) warnings.push('table uses merged cells; check its layout')
    for (const cell of Array.from(rows[0].children)) {
      if (cell.nodeName === 'TH') continue
      const th = doc.createElement('th')
      while (cell.firstChild) th.appendChild(cell.firstChild)
      rows[0].replaceChild(th, cell)
    }
    for (const cell of all('td, th', table)) {
      for (const el of all('br', cell)) el.parentNode!.replaceChild(doc.createTextNode(' '), el)
      for (const el of all('p, div', cell)) {
        el.appendChild(doc.createTextNode(' '))
        unwrap(el)
      }
      eachText(cell, (t) => (t.data = t.data.replace(/\s*\n\s*/g, ' ').replace(/\|/g, PIPE)))
    }
  }

  // -- emphasis that Markdown cannot express as written
  for (const el of all('b, strong, i, em')) {
    if (!attached(el)) continue
    for (const side of ['firstChild', 'lastChild'] as const)
      while (el[side]?.nodeName === 'BR') el.parentNode!.insertBefore(el[side]!, side === 'firstChild' ? el : el.nextSibling)
    const kind = /^(B|STRONG)$/.test(el.nodeName) ? 'b, strong' : 'i, em'
    if (el.parentElement?.closest(kind) || !el.textContent!.trim()) {
      unwrap(el)
      continue
    }
    for (let next = el.nextSibling; next && next.nodeType === 1 && (next as Element).matches(kind); next = el.nextSibling) {
      while (next.firstChild) el.appendChild(next.firstChild)
      remove(next as Element)
    }
    const text = el.textContent!
    const [before, after] = [el.previousSibling?.textContent ?? '', el.nextSibling?.textContent ?? '']
    if (/[^\p{L}\p{N}\s]$/u.test(text) && /^[\p{L}\p{N}]/u.test(after)) el.parentNode!.insertBefore(doc.createTextNode(' '), el.nextSibling)
    if (/^[^\p{L}\p{N}\s]/u.test(text) && /[\p{L}\p{N}]$/u.test(before)) el.parentNode!.insertBefore(doc.createTextNode(' '), el)
  }
  for (const h of all('h1, h2, h3, h4, h5, h6')) {
    for (const br of all('br', h)) br.parentNode!.replaceChild(doc.createTextNode(' '), br)
    for (const el of all('b, strong', h)) unwrap(el)
  }
  eachText(root, (t) => (t.data = t.data.replace(/[\u200b\u200c\ufeff]/g, '').replace(/\u00a0/g, ' ')))

  const td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*' })
  td.use(gfm)
  td.addRule('heading', {
    filter: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
    replacement: (content, node) => {
      const text = content.replace(/\s+/g, ' ').trim()
      if (!text) return ''
      const id = (node as HTMLElement).getAttribute('id')
      const sameAsGenerated = id === new GithubSlugger().slug(node.textContent!.trim())
      const anchor = id && !sameAsGenerated && /^[^\s"<>{}]+$/.test(id) ? `${tokenText({ kind: 'anchor', id })}\n\n` : ''
      // the page title is the only h1
      return `\n\n${anchor}${'#'.repeat(Math.max(2, Number(node.nodeName[1])))} ${text}\n\n`
    },
  })
  td.addRule('link', {
    filter: (node) => node.nodeName === 'A',
    replacement: (content, node) => {
      const text = content.replace(/\s*\n\s*/g, ' ')
      const href = legacyHref((node as HTMLElement).getAttribute('href') ?? '')
      if (!text.trim()) return ''
      if (!href) return text
      const [, lead, label, trail] = text.match(/^(\s*)([\s\S]*?)(\s*)$/)!
      return `${lead}[${label}](${href})${trail}`
    },
  })

  const markdown = stripManualToc(escapeForMdx(td.turndown(root as unknown as TurndownService.Node)))
    .replaceAll(PIPE, '\\|')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { markdown, assets, omissions, warnings }
}

function eachText(node: Node, fn: (t: Text) => void) {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) fn(child as Text)
    else eachText(child, fn)
  }
}

const safeHref = (href: string) =>
  href.replace(/[\s()<>{}\\]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)

/** A Legacy Site link made root-relative. Returns '' when the text should stay but the link should not. */
export function legacyHref(raw: string): string {
  let href = raw.trim()
  if (LEGACY_ORIGIN.test(href)) href = href.replace(LEGACY_ORIGIN, '') || '/'
  if (/^\?/.test(href)) href = `/${href}`
  if (/^\/tag\//.test(href)) return ''
  const category = href.match(/^\/category\/(?:[\w-]+\/)*?([\w-]+)\/?(?:[?#]|$)/)?.[1]
  const topic = category && explicitTopicForCategory(category)
  if (topic) href = `/library/topic/${topic}/`
  if (/^www\./i.test(href)) href = `https://${href}`
  if (!/^(https?:\/\/|\/|#|mailto:|tel:)/i.test(href) || href === '#') return ''
  return safeHref(href)
}

/** Hand-written tables of contents duplicate the generated one. */
function stripManualToc(md: string): string {
  return md.replace(/^#{2,6} (?:table of contents|contents)\s*\n+(?:[ \t]*(?:[-*]|\d+\.)\s+\[[^\n]*\]\([^\n]*#[^\n]*\)[ \t]*\n+)+/gim, '')
}

/** Escape what MDX reads as JSX, expressions or ESM, leaving inline code spans alone. */
export function escapeForMdx(md: string): string {
  return md
    .split('\n')
    .map((line) =>
      line
        .split(/((?<![\\`])(`+)(?!`)[\s\S]*?(?<!`)\2(?!`))/)
        .filter((_, i) => i % 3 !== 2)
        .map((part, i) => (i % 2 ? part : part.replace(/(?<!\\)[{}]/g, '\\$&').replace(/</g, '&lt;')))
        .join('')
        .replace(/^(import|export)(?=[\s{*])/, (w) => `&#${w.charCodeAt(0)};${w.slice(1)}`)
    )
    .join('\n')
}

/** Put a rendered block where its token was, repeating any list or quote prefix on every line. */
export function fillToken(markdown: string, key: string, rendered: string): string {
  const token = `${OPEN}${key}${CLOSE}`
  return markdown
    .split('\n')
    .map((line) => {
      const at = line.indexOf(token)
      if (at < 0) return line
      const prefix = line.slice(0, at).replace(/[^>\s]/g, ' ')
      return line.replace(token, () => rendered.split('\n').map((l, i) => (i && l ? prefix + l : l || (i ? prefix.trimEnd() : ''))).join('\n'))
    })
    .join('\n')
}

export function fence(code: string, lang: string, title?: string): string {
  const longest = Math.max(2, ...(code.match(/`{3,}/g) ?? []).map((m) => m.length))
  const ticks = '`'.repeat(longest + 1)
  return `${ticks}${lang}${title ? ` title="${title.replace(/["`]/g, '')}"` : ''}\n${code}\n${ticks}`
}
