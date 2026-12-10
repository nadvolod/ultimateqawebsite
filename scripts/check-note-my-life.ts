/**
 * Fails the build if a Note My Life update is missing the fields the cross-repo workflow must produce.
 * See docs/migration-phases.md.
 *
 *   npx tsx scripts/check-note-my-life.ts
 */
import fs from 'node:fs'
import path from 'node:path'
import matter from 'gray-matter'

const ROOT = path.resolve(__dirname, '..')
const DIR = path.join(ROOT, 'content/note-my-life')
const UTM = 'utm_source=ultimateqa&utm_medium=blog&utm_campaign=nml_updates'

const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((file) => file.endsWith('.mdx')) : []
const failures = files.flatMap((file) => {
  const slug = file.replace(/\.mdx$/, '')
  const { data, content } = matter(fs.readFileSync(path.join(DIR, file), 'utf8'))
  const problems: string[] = []
  if (data.section !== 'note-my-life') problems.push('section must be note-my-life')
  if (!data.title || !data.description || !data.date) problems.push('title, description, and date are required')
  if (typeof data.sourcePath !== 'string' || !data.sourcePath.startsWith('v2/content/blog/')) {
    problems.push('sourcePath must be a v2/content/blog/ path in nadvolod/LifeNotes')
  }
  if (!content.includes(UTM)) problems.push(`body must link to notemylife.com with ${UTM}`)
  if (/<TryNow[\s/>]/.test(content)) problems.push('remove the LifeNotes-only <TryNow /> component')
  return problems.map((problem) => `${slug}: ${problem}`)
})

if (failures.length) {
  console.error(`Note My Life check failed:\n  ${failures.join('\n  ')}`)
  process.exit(1)
}
console.log(`Note My Life updates ok (${files.length} checked)`)
