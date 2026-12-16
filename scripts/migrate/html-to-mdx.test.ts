import assert from 'node:assert/strict'
import { test } from 'node:test'
import { escapeForMdx, fence, fillToken, htmlToMdx, legacyHref, realImageUrl, youtubeEmbed, type Asset } from './lib/html-to-mdx'
import { readSource } from './lib/source-inventory'
import { parseMdx, reconcile, type Manifest } from '../lib-mdx'

const convert = (html: string) => {
  const d = htmlToMdx(html, 'this-post')
  const show = (a: Asset) =>
    a.kind === 'mdx' ? a.mdx : a.kind === 'anchor' ? `<a id="${a.id}" />` : a.kind === 'code' ? fence(a.code, a.lang) : a.kind === 'gist' ? `GIST ${a.id}` : `IMAGE ${a.url}${a.href ? ` -> ${a.href}` : ''}${a.caption ? ` (${a.caption})` : ''}`
  let md = d.markdown
  for (const [k, a] of d.assets) md = fillToken(md, k, show(a))
  return { ...d, md }
}
const GIST = 'https://gist.github.com/someone/0123456789abcdef0123456789abcdef'

test('a lazy-loaded video keeps its real address', () => {
  const { md } = convert('<p>Hi</p><iframe src="about:blank" data-src="https://www.youtube.com/embed/oyVPa5px4E4?feature=oembed&start=30"></iframe>')
  assert.match(md, /<YouTube id="oyVPa5px4E4" start="30" \/>/)
})

test('a captioned embed that WordPress never expanded is still an embed', () => {
  const { md } = convert('<figure class="wp-block-embed"><div class="wp-block-embed__wrapper">\nhttps://youtu.be/i59nkqVNLMs\n</div><figcaption>Watch it</figcaption></figure>')
  assert.match(md, /<YouTube id="i59nkqVNLMs" \/>\s+Watch it/)
})

test('gists survive inside and outside embed wrappers', () => {
  const { md } = convert(`<p>a</p><script src="${GIST}.js"></script><figure class="wp-block-embed"><div class="wp-block-embed__wrapper">${GIST}</div></figure>`)
  assert.equal(md.match(/GIST 0123456789abcdef/g)?.length, 2)
})

test('other scripts are removed', () => assert.equal(convert('<p>a</p><script>alert(1)</script>').md, 'a'))

test('ads are dropped and reported', () => {
  const d = convert('<p>a</p><iframe data-src="//ws-na.amazon-adsystem.com/x"></iframe>')
  assert.equal(d.md, 'a')
  assert.equal(d.omissions[0].kind, 'embed')
})

test('lazy images use the real file, not the placeholder', () => {
  const { assets } = convert('<img src="data:image/svg+xml;base64,x" data-src="https://i0.wp.com/ultimateqa.com/wp-content/uploads/a.png?w=10">')
  assert.deepEqual([...assets.values()], [{ kind: 'image', url: 'https://ultimateqa.com/wp-content/uploads/a.png', alt: '', caption: undefined, href: undefined }])
})

test('src beats a srcset that only lists smaller copies', () => {
  const el = { getAttribute: (n: string) => ({ src: 'https://x.test/a.png', srcset: 'https://x.test/a-300x200.png 300w' })[n] ?? null }
  assert.equal(realImageUrl(el as unknown as Element), 'https://x.test/a.png')
})

test('a linked image keeps a link to a page or download but not to its own file', () => {
  assert.match(convert('<a href="https://ultimateqa.com/wp-content/uploads/a.pdf"><img src="https://x.test/a.png"></a>').md, /-> \/wp-content\/uploads\/a\.pdf/)
  assert.doesNotMatch(convert('<a href="https://x.test/a.png"><img src="https://x.test/a.png"></a>').md, /->/)
})

test('images lifted out of one heading keep their order', () => {
  assert.match(convert('<h2>T <img src="https://x.test/1.png"><img src="https://x.test/2.png"></h2>').md, /## T\s+IMAGE \S+1\.png\s+IMAGE \S+2\.png/)
})

test('quotes and braces in video titles stay valid JSX', () => {
  const { md } = convert('<iframe title="Click &quot;Run&quot; {now}" src="https://www.youtube.com/embed/oyVPa5px4E4"></iframe>')
  assert.doesNotThrow(() => parseMdx(md))
  assert.match(md, /&quot;Run&quot; &#123;now&#125;/)
})

test('JSX, expressions and import lines in prose are text', () => {
  const { md } = convert('<p>import things {like} List&lt;String&gt;</p>')
  const types = JSON.stringify(parseMdx(md))
  assert.doesNotMatch(types, /mdxjsEsm|mdxTextExpression|mdxJsx/)
})

test('inline code is not escaped', () => assert.equal(escapeForMdx('a `List<{x}>` <b>'), 'a `List<{x}>` &lt;b>'))

test('code containing fences gets a longer fence', () => assert.match(fence('```\nx\n```', 'md'), /^````md/))

test('code inside a list item stays inside it', () => {
  const { md } = convert('<ul><li>Do this<pre>a\nb</pre></li></ul>')
  const list = parseMdx(md).children[0] as { type: string; children: { children: { type: string }[] }[] }
  assert.deepEqual(list.children[0].children.map((c) => c.type), ['paragraph', 'code'])
})

test('code WordPress escaped twice is readable again', () => {
  assert.match(convert('<pre>&amp;lt;button&amp;gt;</pre>').md, /<button>/)
  assert.match(convert('<pre>&lt;b&gt; prints &amp;lt;</pre>').md, /<b> prints &lt;/)
})

test('bold text with a trailing line break or touching punctuation still renders', () => {
  for (const html of ['<p><strong>What?<br></strong>Answer</p>', '<p><strong>Note:</strong>text</p>', '<p><strong>a</strong><strong>b</strong></p>']) {
    const text = JSON.stringify(parseMdx(convert(html).md))
    assert.match(text, /"strong"/)
    assert.doesNotMatch(text, /\*\*/)
  }
})

test('tables get a header row, one-line cells and safe pipes', () => {
  const { md } = convert('<table><tr><td>a|b</td><td>c<br>d</td></tr><tr><td><p>1</p><p>2</p></td><td>3</td></tr></table>')
  assert.equal(parseMdx(md).children[0].type, 'table')
  assert.match(md, /a\\\|b \| c d/)
})

test('unrendered Divi shortcodes become content or disappear', () => {
  const { md } = convert('[et_pb_section fb_built=&#8221;1&#8243;][et_pb_row module_id=&#8221;Java&#8221;]<p><a href="#Java">Go</a></p>[et_pb_image src=&#8221;https://x.test/a.png&#8221;][/et_pb_image][/et_pb_row]')
  assert.doesNotMatch(md, /et_pb/)
  assert.match(md, /<a id="Java" \/>[\s\S]*IMAGE https:\/\/x\.test\/a\.png/)
})

test('a link to a fragment that never existed becomes text', () => assert.equal(convert('<p><a href="#nope">See</a></p>').md, 'See'))

test('anchors a plugin generated from heading text are kept', () => {
  assert.match(convert('<p><a href="#What_is_it">See</a></p><h2>What is it?</h2>').md, /\[See\]\(#What_is_it\)\s+<a id="What_is_it" \/>\s+## What is it\?/)
})

test('legacy links become relative, unsafe ones become text', () => {
  assert.equal(legacyHref('https://www.ultimateqa.com/implicit-waits/?a=b'), '/implicit-waits/?a=b')
  assert.equal(legacyHref('https://ultimateqa.community/x'), 'https://ultimateqa.community/x')
  assert.equal(legacyHref('/tag/selenium/'), '')
  assert.equal(legacyHref('javascript:alert(1)'), '')
  assert.equal(legacyHref('https://ultimateqa.com/category/react/'), '/library/topic/web-development/')
  assert.equal(legacyHref('https://ultimateqa.com/category/random/'), '/category/random/', 'an unmapped category must not guess a Topic')
})

test('YouTube ids', () => {
  assert.equal(youtubeEmbed('https://www.youtube.com/watch?feature=x&v=oyVPa5px4E4')?.id, 'oyVPa5px4E4')
  assert.equal(youtubeEmbed('https://www.youtube.com/embed/videoseries?list=PL1'), null)
})

// the checks themselves must fail when content goes missing
const manifest = (over: Partial<Manifest['published']>, exceptions: Manifest['exceptions'] = []): Manifest => ({
  slug: 'p', legacyId: 1, sourceHash: '', exceptions,
  source: { youtube: ['aaaaaaaaaaa'], giphy: [], gists: { g1: ['h1'] }, images: 1, code: 0 },
  published: { youtube: ['aaaaaaaaaaa'], giphy: [], images: { '/blog/p/01-a.webp': 'x' }, code: ['h1'], links: [], ...over },
})
test('a complete Post reconciles', () => assert.deepEqual(reconcile(manifest({})), []))
test('a missing video fails', () => assert.equal(reconcile(manifest({ youtube: [] })).length, 1))
test('a substituted gist fails', () => assert.equal(reconcile(manifest({ code: ['other'] })).length, 1))
test('a missing image fails unless excused', () => {
  assert.equal(reconcile(manifest({ images: {} })).length, 1)
  assert.deepEqual(reconcile(manifest({ images: {} }, [{ kind: 'image', id: 'u', reason: '404' }])), [])
})
test('a stale exception fails', () => assert.equal(reconcile(manifest({}, [{ kind: 'youtube', id: 'zzzzzzzzzzz', reason: '' }])).length, 1))
test('the source reader sees lazy and bare embeds', () => {
  const s = readSource(`<iframe src="about:blank" data-src="https://www.youtube.com/embed/oyVPa5px4E4"></iframe><div class="wp-block-embed__wrapper">\n${GIST}\n</div>`)
  assert.deepEqual([s.youtube, Object.keys(s.gists)], [['oyVPa5px4E4'], ['0123456789abcdef0123456789abcdef']])
})
