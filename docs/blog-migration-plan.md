# Finish moving ultimateqa.com from WordPress to Vercel

## Decision and scope

Optimize for the earliest safe WordPress shutdown. Keep serving WordPress at the apex while we prepare and test the complete replacement on Vercel. Switch once. Keep WordPress available for rollback for at least 30 days afterward.

An early switch behind a proxy would move DNS sooner. It would also require a second routing policy, a working origin independent of the apex, and another test cycle to prove WordPress can disappear. A proxy could hide missing pages behind successful responses. With 316 posts left and no separate DNS deadline, bulk conversion in parallel with triage removes more work. If the deadline changes, revisit this choice explicitly.

This plan supersedes the fallback and switchover sequence in PR #2’s `docs/migration-phases.md`. When integrating #2, link here from that document and reconcile ADR 0004. Keep ADR 0001’s redirect map, ADR 0002’s frozen Practice Pages and the apex canonical policy. No catch-all WordPress rewrite. Unknown paths return 404.

This PR changes documentation only. Nikolay approves the content decisions, merges #2, confirms **each live change immediately beforehand** and alone cancels hosting. Homepage repositioning, Substack setup, the five business-owner drafts and LifeNotes cross-posting are separate. Keep the newsletter form hidden until a real publication URL exists.

## 1. Start three tracks together

The 2026-11-01 private archive has 326 posts, 53 pages and 329 comments. PR #2 (`2c09780`, includes #1) has 10 migrated posts and 13 frozen pages. Treat this as a baseline. Verify additions, edits and deletions against WordPress before relying on it. Leave comments archived.

### Confirm the deployment target before preview checks

Use Vercel project `ultimate-qa/ultimateqawebsite`, which serves `home.ultimateqa.com`. The local checkout currently links to the duplicate `nadvolods-projects/ultimateqawebsite`. Confirm the domain assignment in Vercel, relink this checkout to the live project before other Vercel CLI work and verify the team and project IDs. Use previews from that project. After checking dependencies and with Nikolay’s approval, disconnect the duplicate from Git. Preserve its history.

### Protect the source

- Request the Yoast Premium redirects, database, full uploads, plugins, themes, configuration and hosting backup now. Reconcile the archive README’s 241 failed media records and 14 missing downloads. Preserve the ConvertKit export separately. Verify the captured `practice-forms/` fixtures and retain sanitized copies privately.
- Keep sensitive exports encrypted with restricted access outside the website repo and build logs. Record checksums, owner and location. Restore to an isolated instance with outbound mail and integrations disabled. Verify posts, media, redirects, drafts and forms. Resolve gaps before switching.
- Use a fresh directory for each snapshot. The archive script skips existing files. Compare IDs, URLs and content hashes including media, even where dates match.

### Repair the converter on PR #2

- Read `wp-json/posts.json` and local media. Cache required gist revisions and selected files once, verify completeness and record hashes. Report missing files for review. Conversion must then reproduce offline. Generate into staging, diff against hand edits and never overwrite reviewed work automatically.
- Prefer real lazy video URLs over blank placeholders. Verify playback on `how-to-use-v0-by-vercel-for-beginners`, `github-spark-an-excellent-ai-developer` and `master-web-development-with-github-spark-ai`. Extract all 218 gist script occurrences before stripping scripts, including those outside embed wrappers. Render code as fenced text. Preserve Giphy, Docs and Vimeo as images or links. Record intentional ad removals.
- Resolve PR #1 review findings on lazy images, quoted alt text, split-body heading IDs, TOC fragments, links, development cache and CTA placement. Treat imported HTML as data. Escape MDX syntax, allow only reviewed components and safe URLs, and reject unexpected expressions, imports and scripts before compilation.
- Compare source to output locally by identity and count for embeds, code, images, links and anchors. Commit a compact expected manifest with source hashes and reviewed exceptions. Add `scripts/check-migrated-posts.ts` to `prebuild` beside the Practice and Note My Life checks. Verify the manifest against actual MDX, assets and compiled output without private data, credentials or network calls. Fail on omissions, duplicates, unexplained changes and stale exceptions. Include negative fixtures for a missing video, substituted gist and broken fragment.
- After the converter fixes and section 3’s per-PR checks pass, Nikolay merges #2 to deploy to home.ultimateqa.com. Smoke-test it before closing #1 as superseded.

### Build the inventory and dry-run conversion

- Generate a private `triage.csv` with `scripts/migrate/triage.ts`. Start with all posts and pages. On day one, request exports and agree on a review date with Nikolay. Join 16 months of Search Console Pages and Top linked pages exports from Nikolay, plus analytics landing pages and access logs where available. Track URL, ID, type, title, date, words, clicks, impressions, inbound links, proposed decision, destination and reason. Missing data stays unknown. Set thresholds after inspecting the distribution. If exports are incomplete on the review date, propose Keep for every cleanly converted post. Flag other items for review. Merge and Retire still require evidence. Nikolay approves either version before publication.
- Run the repaired converter across all remaining posts in staging while waiting for traffic data. Group by shared failures and fix the converter once per pattern. Measure time, size and warning rate on the first pass to size batches. No publication from staging.
- **Keep** the launch set, useful content and pages with meaningful traffic or links. Preserve paths. **Merge** is a post-cutover editorial task. Publish approved candidates at their own URLs as working 200 pages for the switch. Afterward, move unique material into the survivor and ship the direct redirect, updated links, sitemap and URL tests together. **Retire** obsolete content with a direct redirect to a genuine equivalent or an approved 404/410. Avoid unrelated redirects per [Google’s migration guidance](https://developers.google.com/search/docs/crawling-indexing/site-move-with-url-changes).
- **Stop before publishing new batches.** Nikolay reviews and approves the traffic-informed decisions and exceptions. Record the approved version. Reapprove changed decisions after any later delta.

## 2. Publish and route in the same batches

Start with a small representative batch including difficult embeds, a page and an existing redirect. Use a fixture if needed to test merge behavior. Then prioritize high-impact URLs, group clean conversions in larger PRs and isolate manual fixes. Keep each batch independently revertible. Run the checks below for each PR.

- Keep posts in `content/posts/<slug>.mdx` with optimized images under `public/blog/<slug>/`. Check repository size, build duration, deployment limits and topic navigation before increasing batch size. Until cutover, keep links to pending paths absolute on the apex. Track them in the inventory and require zero unresolved dependencies at cutover.
- Assign each page an owner and outcome. Reconcile existing `/` and `/blog/` routes. Deliver or explicitly map `/consulting/`, `/contact/`, `/about/`, `/privacy/`, `/testimonials/` and `/case-studies/`. Verify the consulting CTA and actual lead delivery with approved test data. Inventory subscriptions, confirmations, feeds, webhooks and scheduled jobs. Replace or explicitly retire each dependency.
- Freeze `/link-success/` and `/button-success/` as Practice Pages despite their post type. Preserve the original 13, nested paths, selectors and all five form behaviors. Audit browser requests for WordPress assets and runtime dependencies. Practice submissions simulate success without storing or emailing data.
- Ship redirects with their destinations in `src/data/redirects.json` via `src/middleware.ts`. Preserve form POST rewrites and canonical headers. Scope legacy mappings to GET/HEAD. Exclude API, Next internals and owned routes. Check collisions with static files, dynamic slugs, `next.config.ts` redirects and automatic trailing slashes. Test dotted paths explicitly.
- Flatten Yoast rules to final destinations, including approved external hosts. Map attachments, tags, authors, categories and pagination using exact exceptions before family rules. Require an explicit `legacyCategories` match or a reviewed mapping for category redirects. Never infer a match from `topicForCategories`, which defaults to `test-automation`. Test that an unknown category stays unmapped pending review. No loops, shadowed routes or unreviewed destinations.
- Preserve public uploads referenced by content, CSS, downloads, traffic or backlinks at their original paths, including needed resized variants. Use static storage if bundling is too large. Review remaining files before exposing or retiring them. Keep private backups out of public storage.

## 3. Prove the replacement works independently

**Every PR** runs `npm run lint`, `npx tsc --noEmit` and `npm run build`. Compare the preview to WordPress at 390 and 1440 px for every warning, each high-impact page and a sample per template from clean output. Check rendered code, video playback, images, anchors, CTAs, draft exclusion and canonicals.

Run the changed URLs and regression cases on each batch. Require the full legacy URL suite to pass before cutover. Pending paths can stay open through #2 and individual batches.

Build `scripts/check-legacy-urls.ts` alongside the inventory. Union archived sitemap URLs, REST records, exports, logs, Yoast sources, crawled internal links and asset references. Keep raw variants, strip sensitive parameters and record expected status, destination, content marker or media type, and indexing policy. Include the encoded `%ef%bf%bc` slug, slash variants, query IDs, feed and malformed or unknown paths.

- Run against the candidate with production host routing. Pin every internal hop to the candidate, including absolute apex links. Block WordPress dependencies in browser tests. Never let a live WordPress response satisfy a check. Check external destinations separately.
- Require matching content at 200, one permanent 301/308 to the expected working destination, or an individually approved 404/410. Test host transitions separately. Fail on soft 404s, unexpected hops, missing files, unresolved inventory entries or mismatched content. Check the exact sitemap set, robots, canonical tags and headers. Submit each Practice form and verify the correct container displays “Thanks for contacting us”.
- Save the report against the deployment ID and inventory revision. Rehearse rollback, including a client with a cached apex-to-home redirect. No switch until all checks pass, backups restore, monitoring works and the rollback owner is ready.

## 4. Switch with Nikolay

1. Record current Cloudflare DNS values, TTLs, proxy settings, redirects, caches, Vercel domains, environment and deployment IDs. Check historical redirect status and cache lifetime. Use [DNS-only records](https://vercel.com/guides/using-cloudflare-with-vercel) for apex and www unless required Cloudflare protections or rules depend on proxying. Inventory those dependencies and test equivalent behavior before removing any proxy. If needed, lower TTLs in advance. Allow previous TTLs to expire. Keep home serving 200 throughout rollback eligibility.
2. Check effective CAA records for both names and confirm they permit issuance and renewal. Verify apex and www ownership on `ultimate-qa/ultimateqawebsite`, pre-issue TLS using [Vercel’s certificate procedure](https://vercel.com/docs/domains/pre-generating-ssl-certs) and test both hosts before routing traffic. Preserve the working home deployment. Stage a production candidate with `NEXT_PUBLIC_SERVE_ORIGIN=https://ultimateqa.com` explicitly set **before build**. PR #2 defaults to home when unset. Verify production indexing, sitemap and robots without preview restrictions. Test home.ultimateqa.com on that exact apex-configured build. Require 200 responses, no redirect to the apex, working assets and forms, and apex canonicals.
3. Freeze editing, capture fresh backups and reconcile the final delta including redirects and uploads. Rebuild if needed and rerun the full suite against the exact release. Account for incoming forms and other writes during propagation and rollback. Stop on drift.
4. Leave the WordPress homepage redirect to home in place. Verify it originates on WordPress and ends at a working 200 on home. Stop if a shared edge rule would also redirect the new apex. Route only apex and www web records to the tested deployment. Preserve MX, SPF, other mail records, courses, academy and projects. Serve www directly or temporarily redirect to the healthy apex. Keep home available with apex canonicals.
5. Immediately verify TLS, homepage, top URLs, leads, practice POSTs, assets and indexing from outside Cloudflare’s origin network. Run the full live suite, compare errors and latency to the recorded baseline, check mail and untouched subdomains, and submit the apex sitemap once stable.

**Rollback** on a TLS failure, loop, broken critical journey, indexing block, unexpected high-value 404 or sustained error spike. Agree thresholds and rollback authorization with Nikolay before switching. Stop rollout, remove any reverse host redirects, restore the recorded home deployment and environment, verify home returns 200, then restore recorded DNS and proxy settings. Confirm the unchanged WordPress homepage redirect still works. Purge caches, monitor both origins through propagation, reconcile writes and rerun smoke tests. Keep both origins healthy until DNS settles.

## 5. Retire WordPress only after evidence

Monitor errors, latency, missing URLs, lead delivery and residual WordPress requests daily. Check Search Console weekly for at least four weeks. Fix legitimate misses and rerun the inventory. Keep WordPress recoverable for at least 30 days after the last required dependency moves and the switch succeeds. Extend for unresolved regressions.

After ending the rollback window, make www and home permanent path-and-query-preserving redirects only where safe. Check old cached redirects in both directions. If apex-to-home caching can still loop, leave home serving the affected paths with apex canonicals. Verify host and legacy rules together for chains. Keep long-term redirects on Vercel.

Require a final independent URL pass, no unexplained WordPress dependency, reconciled writes, verified final backup and restore, and confirmation that cancellation leaves DNS, email and other services intact. Then Nikolay can cancel WPMUDev. Record the final deployment, monitoring owner and archive location privately and update the migration docs.
