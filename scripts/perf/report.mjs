/**
 * Turn results.json (measure.mjs) and visits.json (visit.mjs) into graphs and a summary.
 *
 *   node scripts/perf/report.mjs [--in .migration/perf] [--out .migration/perf/report]
 *
 * Speed comes from Lighthouse. Download sizes come from full visits, because the Legacy Site holds back most of its
 * scripts until a visitor touches the page and Lighthouse never does.
 *
 * Each article's figure is the median of its runs. Overall figures are the average of the articles' medians.
 * Writes summary.json, summary.md and one SVG and PNG per graph.
 */
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

const arg = (name, fallback) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : fallback)
const IN = arg('in', '.migration/perf')
const data = JSON.parse(fs.readFileSync(path.join(IN, 'results.json'), 'utf8'))
const visits = JSON.parse(fs.readFileSync(path.join(IN, 'visits.json'), 'utf8'))
for (const v of visits.rows) data.rows.push({ page: v.page, site: v.site, run: v.run, device: 'visit', ...v.full, firstBytes: v.initial.bytes })
const OUT = arg('out', '.migration/perf/report')
fs.mkdirSync(OUT, { recursive: true })

const SITES = { before: { name: 'WordPress', color: '#f47230' }, after: { name: 'Self-hosted on Vercel', color: '#257de0' } }
const SPEED = ['score', 'fcp', 'lcp', 'speedIndex', 'tbt', 'cls']
const WEIGHT = ['bytes', 'js', 'css', 'images', 'fonts', 'requests', 'hosts', 'firstBytes']
const METRICS = { mobile: SPEED, desktop: SPEED, network: ['ttfb'], visit: WEIGHT }
const DEVICES = Object.keys(METRICS)
const quantile = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b)
  const i = (s.length - 1) * q
  return s[Math.floor(i)] + (s[Math.ceil(i)] - s[Math.floor(i)]) * (i % 1)
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length
const values = (page, site, device, metric) => {
  const found = data.rows.filter((r) => r.page === page && r.site === site && r.device === device).map((r) => r[metric])
  if (!found.length) throw new Error(`no ${device} results for ${page} on ${site}`)
  return found
}

const articles = data.pages.flatMap((page) =>
  DEVICES.flatMap((device) =>
    METRICS[device].map((metric) => {
      const row = { page, device, metric }
      for (const site of Object.keys(SITES)) {
        const v = values(page, site, device, metric)
        Object.assign(row, { [site]: quantile(v, 0.5), [`${site}Low`]: Math.min(...v), [`${site}High`]: Math.max(...v), runs: v.length })
      }
      return row
    })
  )
)
const overall = DEVICES.flatMap((device) =>
  METRICS[device].map((metric) => {
    const rows = articles.filter((r) => r.device === device && r.metric === metric)
    return { device, metric, before: mean(rows.map((r) => r.before)), after: mean(rows.map((r) => r.after)) }
  })
)
const get = (device, metric) => overall.find((r) => r.device === device && r.metric === metric)

const seconds = (v) => `${(v / 1000).toFixed(2)} s`
const kb = (v) => (v >= 1024 * 1000 ? `${(v / 1024 / 1024).toFixed(1)} MB` : `${Math.round(v / 1024)} KB`)
const whole = (v) => String(Math.round(v))
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const label = (page) => ({
  'daily-time-savings': 'Daily time savings',
  'appium-with-java-ai-case-study': 'Appium with Java',
  'build-an-ai-system-that-reviews-your-code-yes-really': 'AI code review system',
  'interacting-with-web-elements': 'Interacting with elements',
  'unveiling-thumbnail-wizard': 'Thumbnail Wizard',
})[page] ?? page

/** Grouped horizontal bars: one row per group, WordPress above self-hosted, every bar labelled with its value. */
function bars(file, title, subtitle, groups, format, max, tool = 'Lighthouse 13.8') {
  const W = 1200, left = 290, right = 130, top = 178, bar = 24, gap = 2, row = 88
  const H = top + groups.length * row + 52
  const top_ = max ?? Math.max(...groups.flatMap((g) => [g.before, g.after]))
  const x = (v) => (v / top_) * (W - left - right)
  const font = 'font-family="Helvetica Neue, Helvetica, Arial, sans-serif"'
  let key = 48
  const legend = Object.values(SITES).map((s) => {
    const out = `<rect x="${key}" y="124" width="16" height="16" rx="3" fill="${s.color}"/><text x="${key + 25}" y="138" font-size="20" fill="#191919">${s.name}</text>`
    key += 150
    return out
  })
  const body = groups.map((g, i) => {
    const y = top + i * row + (row - 2 * bar - gap) / 2
    const one = (site, dy) => {
      const w = Math.max(x(g[site]), 1), r = Math.min(4, w)
      return `<path d="M${left} ${y + dy}h${w - r}a${r} ${r} 0 0 1 ${r} ${r}v${bar - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - r)}z" fill="${SITES[site].color}"/><text x="${left + w + 10}" y="${y + dy + 18}" font-size="19" fill="#191919">${format(g[site])}</text>`
    }
    return `<text x="${left - 18}" y="${y + bar + 8}" text-anchor="end" font-size="20" fill="#191919">${escape(g.name)}</text>${one('before', 0)}${one('after', bar + gap)}`
  })
  const when = new Date(data.startedAt).toLocaleDateString('en-US', { dateStyle: 'medium' })
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${escape(title).replace(/"/g, '&quot;')}" ${font}><rect width="${W}" height="${H}" fill="#fff"/><text x="48" y="62" font-size="34" font-weight="700" fill="#191919">${escape(title)}</text><text x="48" y="96" font-size="20" fill="#666">${escape(subtitle)}</text>${legend.join('')}<line x1="${left}" y1="${top}" x2="${left}" y2="${H - 52}" stroke="#c2c2c2"/>${body.join('')}<text x="48" y="${H - 18}" font-size="16" fill="#666">${tool}, ${data.pages.length} articles, median of ${data.runs} runs each, ${when}. Lab tests, not real visitors.</text></svg>`
  fs.writeFileSync(path.join(OUT, `${file}.svg`), svg)
  return sharp(Buffer.from(svg), { density: 144 }).png().toFile(path.join(OUT, `${file}.png`))
}

const pair = (name, r) => ({ name, before: r.before, after: r.after })
const change = (r, better = 'lower') => {
  const pct = Math.round(Math.abs(1 - r.after / r.before) * 100)
  return pct === 0 ? 'about the same' : `${pct}% ${r.after < r.before ? 'lower' : 'higher'}${(r.after < r.before) === (better === 'lower') ? '' : ' (worse)'}`
}
const lcp = get('mobile', 'lcp')
await bars('largest-paint', 'Time until the main content appears', 'Largest Contentful Paint, average of all articles. Lower is better.', [pair('Phone', lcp), pair('Desktop', get('desktop', 'lcp'))], seconds)
await bars('score', 'Lighthouse performance score', 'Out of 100, average of all articles. Higher is better.', [pair('Phone', get('mobile', 'score')), pair('Desktop', get('desktop', 'score'))], whole, 100)
await bars('download', 'What a phone downloads per article', 'One visit, scrolling to the end. Compressed size, average of all articles. Lower is better.', [pair('Everything', get('visit', 'bytes')), pair('Styles', get('visit', 'css')), pair('JavaScript', get('visit', 'js')), pair('Fonts', get('visit', 'fonts')), pair('Images', get('visit', 'images'))], kb, undefined, 'Chrome')
await bars('by-article', 'Main content on a phone, article by article', 'Largest Contentful Paint. Lower is better.', data.pages.map((p) => pair(label(p), articles.find((r) => r.page === p && r.device === 'mobile' && r.metric === 'lcp'))), seconds)

const table = [
  ['Lighthouse score', 'score', whole, 'higher'], ['First paint', 'fcp', seconds], ['Largest paint', 'lcp', seconds], ['Speed Index', 'speedIndex', seconds],
  ['Blocking time', 'tbt', (v) => `${Math.round(v)} ms`], ['Layout shift', 'cls', (v) => v.toFixed(3)],
  ['Total download', 'bytes', kb], ['JavaScript', 'js', kb], ['Styles', 'css', kb], ['Images', 'images', kb], ['Fonts', 'fonts', kb],
  ['Requests', 'requests', whole], ['Servers contacted', 'hosts', whole], ['Download before any touch', 'firstBytes', kb],
]
const md = Object.entries({ mobile: 'Phone', desktop: 'Desktop', visit: 'One phone visit, scrolling to the end' }).map(([device, heading]) => [`### ${heading}`, '', '| | WordPress | Self-hosted | Change |', '|---|---|---|---|', ...table.filter(([, m]) => METRICS[device].includes(m)).map(([name, m, f, better]) => { const r = get(device, m); return `| ${name} | ${f(r.before)} | ${f(r.after)} | ${r.before ? change(r, better) : '–'} |` })].join('\n'))
const t = get('network', 'ttfb')
md.push(`### Network\n\nServer response (time to first byte): WordPress ${Math.round(t.before)} ms, self-hosted ${Math.round(t.after)} ms.`)
fs.writeFileSync(path.join(OUT, 'summary.md'), `${md.join('\n\n')}\n`)
const { rows, ...run } = data
fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify({ run: { ...run, after: undefined, rows: rows.length }, overall, articles: articles.map((r) => ({ ...r, name: label(r.page) })) }, null, 1))
// Display units, rounded as shown, so a dashboard prints exactly what its data file holds
const units = { score: [1, 0, ''], fcp: [1000, 2, 's'], lcp: [1000, 2, 's'], speedIndex: [1000, 2, 's'], tbt: [1, 0, 'ms'], ttfb: [1, 0, 'ms'], cls: [1, 3, ''], requests: [1, 0, ''], hosts: [1, 0, ''] }
const names = { ...Object.fromEntries(table.map(([name, m]) => [m, name])), ttfb: 'Server response' }
const shown = (row) => {
  const [by, digits, unit] = units[row.metric] ?? [1024, 0, 'KB']
  const round = (v) => Number((v / by).toFixed(digits))
  const out = { ...row, label: names[row.metric], unit }
  for (const k of ['before', 'beforeLow', 'beforeHigh', 'after', 'afterLow', 'afterHigh']) if (k in row) out[k] = round(row[k])
  return out
}
const meta = [{ label: 'Tool', value: data.lighthouse }, { label: 'Measured', value: `${data.startedAt} to ${data.finishedAt}` }, { label: 'Runs', value: `${data.runs} per article, device and site` }]
fs.writeFileSync(path.join(OUT, 'overall.json'), JSON.stringify({ rows: overall.map((r) => ({ key: `${r.device}-${r.metric}`, ...shown(r) })), meta }))
fs.writeFileSync(path.join(OUT, 'articles.json'), JSON.stringify({ rows: articles.map((r) => ({ key: `${r.page}-${r.device}-${r.metric}`, name: label(r.page), ...shown(r) })), meta }))
console.log(md.join('\n\n'))
