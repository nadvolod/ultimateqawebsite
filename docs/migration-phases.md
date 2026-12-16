# Remaining migration phases

Phase 1 is the magazine on this branch: `/blog/`, `/library/`, root-level Legacy Post URLs, the Note My Life section, and apex canonicals while the app is still on home.ultimateqa.com (ADR 0004). The rest of the move is below.

Vocabulary is in `GLOSSARY.md`. Legacy URL redirects are ADR 0001. Practice Pages are ADR 0002.

## Phases 2 and 3 — the remaining posts and the domain switch

These follow [the blog migration plan](blog-migration-plan.md), which replaces the steps that used to be here. The main change: there is **no WordPress fallback**. The domain moves once, after every Legacy URL has an answer on this app, and an unknown path is a 404.

What is built:

| Step | Command or file |
|---|---|
| Convert Posts from the private Archive into `.migration/staging` | `npx tsx scripts/migrate/convert-posts.ts --all` |
| Publish reviewed Posts into the site | `npx tsx scripts/migrate/convert-posts.ts --publish <slugs>`, then `npm run migrate:routes` |
| Propose Keep, Merge or Retire for every URL | `npx tsx scripts/migrate/triage.ts` (writes to the private Archive) |
| Check published Posts against their source on every build | `npm run check:posts` |
| Redirects and removed pages (ADR 0001) | `src/data/legacy/redirects.json`, resolved in `src/lib/legacy.ts` |
| Request every Legacy URL from a running copy | `npm run check:urls -- <base URL>`; add `--final` before the switch |

Practice Pages stay frozen (ADR 0002).

## Cross-repo automation — Note My Life launch posts

Note My Life (notemylife.com, repo `nadvolod/LifeNotes`) publishes user-facing launch posts in `v2/content/blog/*.mdx`. This site republishes an adaptation under `content/note-my-life/<slug>.mdx` at `/blog/note-my-life/<slug>/`. The workflow that opens those pull requests lives in LifeNotes. It is not added in this PR, and it must not push to `main` here.

### When it runs

On push to the LifeNotes default branch, for files under `v2/content/blog/` that were added or whose front matter changed.

Skip a file when any of these is true:

- `draft: true`
- `userFacing: false` (the field to add in LifeNotes; prefer this over guessing)
- `feature` contains "internal" (case-insensitive), as in `Internal Documentation Refresh`
- the slug contains `no-user-impact`, `no-impact-for-users`, `no-app-changes`, `no-visible-changes`, or `documentation-update`

Do not skip on the sentence "nothing about this changes your saved notes." Real product posts say that about existing accounts.

### What the pull request contains

One branch per slug, `nml/<slug>`, against `main` of `nadvolod/ultimateqawebsite`. If an open pull request for that slug already exists, push to its branch instead of opening another.

The commit adds or updates `content/note-my-life/<slug>.mdx` only. Required front matter, which `npm run check:note-my-life` enforces on every build:

- `title`, `description`, `date`
- `section: note-my-life`
- `sourcePath: v2/content/blog/<file>.mdx`
- `ctas: []` unless a later edit deliberately chooses an Offer. A Note My Life update does not get the consulting pitch by default when `ctas` is an empty list.
- the body contains `utm_source=ultimateqa&utm_medium=blog&utm_campaign=nml_updates` on every link to notemylife.com
- no `<TryNow />`. That component exists only in LifeNotes. Strip it, and rewrite LifeNotes links that point at `/blog/...` to `https://notemylife.com/blog/...` plus the UTM query. A relative `/blog/...` link on this site is an UltimateQA path.

The workflow may copy the source body through that transform and open the pull request as a draft when any JSX component other than `Figure` or `YouTube` remains. A person reviews the voice before marking it ready. The build fails closed if the UTM or `sourcePath` is missing, so a silent bad import cannot merge.

### Credentials

A fine-grained token or a GitHub App installed on `nadvolod/ultimateqawebsite` with contents and pull requests on that repo only. Store it in LifeNotes secrets. It does not need admin, and it does not get a token that can push to `main`.

### What this repo already provides

- The section and the listing page at `/blog/note-my-life/`
- `src/lib/notemylife.ts` (`noteMyLifeUrl`) for the same UTM in components
- `scripts/check-note-my-life.ts`, run from `prebuild`
- Posts kept off the root `[slug]` route so a future Legacy URL can still occupy `/<slug>/`
