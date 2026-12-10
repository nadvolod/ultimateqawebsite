# Remaining migration phases

Phase 1 is the magazine on this branch: `/blog/`, `/library/`, root-level Legacy Post URLs, the Note My Life section, and apex canonicals while the app is still on home.ultimateqa.com (ADR 0004). The phases below are not implemented here.

Vocabulary is in `GLOSSARY.md`. Legacy URL redirects are ADR 0001. Practice Pages are ADR 0002.

## Phase 2 — Batch migration from the archive

Source: the private archive repo `nadvolod/ultimateqa-archive`. It is the owner-held copy of the Legacy Site (export, database, media), not a second public site.

For each batch:

1. Triage the batch into Keep, Merge, and Retire using search and traffic data. The Launch Set already on this site stays put.
2. Convert Keep posts with `scripts/migrate/convert-posts.ts`. Publish them at the original Legacy URL (`/<slug>/`, trailing slash). Do not invent new paths for posts that already have one.
3. Add Merge and Retire entries to the Redirect Map (ADR 0001): one JSON file, looked up in middleware, including wildcard families such as `/tag/*`. A merged post's Legacy URL redirects to the post that absorbed it. A retired URL redirects to the closest relevant page.
4. Check outbound links the way the first batch did. A link to a path this app does not serve yet stays an absolute `https://ultimateqa.com/...` URL, which is WordPress until cutover and this app after it.
5. Open one PR per batch. Do not rewrite URLs that are already live on WordPress under a different slug.

Practice Pages stay frozen (ADR 0002). They are not part of a content batch.

## Phase 3 — Apex cutover

Cutover is the moment ultimateqa.com is served by this app instead of WordPress. Order matters, because the apex is behind Cloudflare and WordPress still has to answer paths that have not been migrated.

1. **Know the WordPress origin hostname.** It is the WPMUDev host that answers WordPress today, not `ultimateqa.com`. If the fallback target is the apex, the proxy loops. The hostname is configuration (`WP_FALLBACK_ORIGIN`), supplied at cutover. This document does not guess it.
2. **Attach the domain on Vercel.** Add `ultimateqa.com` to the project that already serves home.ultimateqa.com. Issue the certificate through Vercel.
3. **Point Cloudflare at Vercel.** Change the apex record so Cloudflare sends `ultimateqa.com` to Vercel. Leave Cloudflare as the DNS host. Do this only after the Vercel domain is verified, so the apex does not point at a project that rejects the host.
4. **Fallback for unmigrated paths.** Middleware checks the path against routes this app owns: pages in the app router, Keep posts, Practice Pages, and files in `public/`. Anything else is rewritten, not redirected, to `https://<WP_FALLBACK_ORIGIN><path>` with the original query string. The browser stays on `ultimateqa.com/<path>/`. WordPress renders the page. As a batch from Phase 2 lands, that path stops matching the fallback and this app serves it.
5. **Redirect the subdomain.** `home.ultimateqa.com` 301s to `https://ultimateqa.com` on the same path. A Vercel domain redirect is enough. Middleware can do it too if the host header is the subdomain, but it must not 301 a request that is already on the apex.
6. **Canonicals and the sitemap.** Set `NEXT_PUBLIC_SERVE_ORIGIN=https://ultimateqa.com` (or remove the override) so `sitemap.xml` lists apex URLs. `rel=canonical` is already the apex (ADR 0004). Remove the WordPress plugin that redirects `/` to home.ultimateqa.com before the apex is attached, or the homepage canonical and that redirect fight each other.
7. **Fallback period.** Keep the WordPress origin reachable for 30 days, then shut it down and delete the fallback. After that, an unknown path is a 404 on this app, plus the Redirect Map for retired URLs.

Do not proxy `/api/` or `/_next/` to WordPress.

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
