import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveLegacy } from '../src/lib/legacy'

const go = (url: string) => {
  const u = new URL(url, 'https://ultimateqa.com')
  return resolveLegacy(u.pathname, u.searchParams)
}

test('a mapped category goes straight to its Topic, with or without a slash, parent or page number', () => {
  for (const p of ['/category/react/', '/category/react', '/category/anything/react/', '/category/react/page/2/', '/category/react/feed/'])
    assert.deepEqual(go(p), { status: 308, to: '/library/topic/web-development/' }, p)
})
test('an unmapped category is never guessed', () => assert.equal(go('/category/random/'), null))
test('a reviewed redirect works without its slash', () => assert.deepEqual(go('/fake-pricing-page'), { status: 308, to: '/automation/fake-pricing-page/' }))
test('a post id resolves only once that Post is migrated', () => {
  assert.equal(go('/?p=1'), null)
  assert.equal(go('/?p=__proto__'), null)
  assert.equal(go('/?utm_source=x'), null)
})
test('extra pages hang off migrated Posts only', () => {
  assert.deepEqual(go('/daily-time-savings/amp/'), { status: 308, to: '/daily-time-savings/' })
  assert.equal(go('/not-migrated/amp/'), null)
  assert.equal(go('/daily-time-savings/unknown/'), null)
})
test('pages, unknown paths and malformed encoding fall through', () => {
  for (const p of ['/', '/daily-time-savings/', '/nope/', '/%E0%A4%A/', '/constructor/', '/constructor/x/', '/__proto__/amp/']) assert.equal(go(p), null, p)
})
