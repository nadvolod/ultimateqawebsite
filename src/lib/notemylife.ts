/** Public site for Note My Life. Apex redirects to www and keeps the query string. */
export const NOTE_MY_LIFE_ORIGIN = 'https://notemylife.com'

/** Campaign shared by every UltimateQA link into Note My Life. */
export const NOTE_MY_LIFE_UTM = {
  utm_source: 'ultimateqa',
  utm_medium: 'blog',
  utm_campaign: 'nml_updates',
} as const

/** Absolute Note My Life URL with the blog campaign attached. `path` is a site path such as `/pricing`. */
export function noteMyLifeUrl(path = '/'): string {
  const url = new URL(path.startsWith('/') ? path : `/${path}`, NOTE_MY_LIFE_ORIGIN)
  for (const [key, value] of Object.entries(NOTE_MY_LIFE_UTM)) url.searchParams.set(key, value)
  return url.toString()
}
