# Finish moving ultimateqa.com from WordPress to ultimateqawebsite

## Context

The blog at ultimateqa.com still runs on WordPress. The goal is to host the posts as MDX in `nadvolod/ultimateqawebsite` on Vercel, then switch the domain over and shut WordPress down.

A plan and two PRs already exist:

- **PR #2** (`cursor/note-my-life-phase-1-82c8`) contains all of PR #1 plus Note My Life posts, canonicals, sitemap and robots. Open, mergeable, checks passing.
- **`docs/migration-phases.md`** (in PR #2) describes the remaining work: Phase 2 (batches) and Phase 3 (cutover). This plan carries those out.
- **`nadvolod/ultimateqa-archive`** holds a snapshot from 2026-11-01. No post has been published or modified on WordPress since.

| Content | Total | Done (in PR #2) | Left |
|---|---|---|---|
| Posts | 326 | 10 | 316 |
| Pages | 53 | 13 frozen Practice Pages | the rest |

**Decisions made:** choose posts by traffic (Keep / Merge / Retire); scope includes the domain switch and WordPress shutdown.

## Needed from Nikolay

| What | Blocks |
|---|---|
| Google Search Console exports for ultimateqa.com, 16 months: Pages (clicks, impressions) and Links > Top linked pages. Analytics landing pages if available | Step 2 |
| Approval of the triage sheet | Step 3 |
| Yoast Premium redirect export; database dump; any missing uploads (listed in the archive README) | Step 4, and WordPress deletion |
| WordPress origin hostname on WPMUDev, confirmed to answer directly | Step 5 |
| Cloudflare access, or someone to make the DNS change | Step 5 |

Step 1 needs none of these.

## Step 1: Fix and land PR #2

Work on the PR #2 branch.

**Converter bugs to fix first**, in `scripts/migrate/convert-posts.ts`:

- **Videos are lost.** Lazy loading puts the real URL in `data-src` and leaves `src="about:blank"`; the converter reads only `src`. All three converted posts with a video are missing it: `how-to-use-v0-by-vercel-for-beginners`, `github-spark-an-excellent-ai-developer`, `master-web-development-with-github-spark-ai`.
- **Code samples are lost.** `<script>` tags are removed before gists are read. Of 218 gist scripts in the archive, 189 sit outside the embed blocks the converter handles.
- **Other embeds vanish silently.** Giphy (71), Amazon ads (12), Google Docs (2), Vimeo (1). Convert Giphy, Docs and Vimeo to an image or link; drop the ads.
- **Open CodeRabbit findings on PR #1:** lazy-image fallback, quotes in alt text breaking MDX, links to unmigrated posts becoming 404s, absolute table-of-contents links, duplicate heading IDs across the split body, dev cache, CTA placement. Review each; fix the valid ones.

**Also:**

- Read from the local archive (`wp-json/posts.json`, `media/`) instead of the live API, so conversion still works after WordPress is gone.
- Add `scripts/check-migrated-posts.ts`, run from `prebuild` beside the existing checks. For each post, compare source and MDX counts of videos, gists, images and code blocks; compile the MDX; check internal links. Any unexplained loss fails.
- Re-convert the affected posts, keeping hand edits.

Nikolay merges PR #2 (this deploys to home.ultimateqa.com); then close PR #1 as superseded.

## Step 2: Triage by traffic

Add `scripts/migrate/triage.ts`, which joins the exports with the archive and writes `docs/triage.csv`: URL, type, title, date, words, clicks, impressions, inbound links, proposed verdict, destination, reason. Cover **posts and pages**, because pages disappear with WordPress too.

Proposed rules; set the cutoffs after seeing the real distribution:

- **Keep:** meaningful clicks or inbound links, or still useful to current readers.
- **Merge:** overlapping series with little traffic each. Likely groups: Elements Identification, Implicit and Explicit Waits, Page Objects, Sauce Labs, Applitools. Redirect to the strongest post, after moving over anything unique.
- **Retire:** expired sales, giveaways, past events, empty posts. Redirect to the closest relevant page.

Special cases:

- `/link-success/` and `/button-success/` are empty posts, but the frozen `simple-html-elements-for-automation` page links to them. Freeze them as Practice Pages (ADR 0002).
- `/consulting/`, `/about/`, `/contact/`, `/privacy/`, `/testimonials/` and `/case-studies/` need a real page or a chosen destination. The site's consulting CTA points at `/consulting/`.
- One slug starts with an encoded invisible character (`%ef%bf%bc…`); test it explicitly.

**Stop here for Nikolay's approval of the CSV.**

## Step 3: Migrate in batches

One PR per batch, highest traffic first, about 25–40 posts each:

1. Convert the Keep posts to `content/posts/<slug>.mdx` with images in `public/blog/<slug>/`. URLs stay the same.
2. Finish each Merge in the same PR as the post that absorbs it.
3. Run the checks, then read every post with a warning and a sample of the rest in the Vercel preview.

Compress oversized images and watch repo and build size. Replace the one-page-per-topic list with pagination if a Topic gets too long. Old comments (329) stay in the archive and are not republished.

## Step 4: Redirects and WordPress fallback

- **Redirect map** (ADR 0001): `src/data/redirects.json`, looked up in `src/middleware.ts`. Covers Merge and Retire URLs, pages, the Yoast redirects, and the `/tag/*`, `/category/*`, `/author/*` and attachment families. Reuse `topicForCategories` in `src/data/topics.ts` for categories. No chains or loops.
- **Uploads:** `/wp-content/uploads/*` links will break at shutdown. Keep the files that have inbound links; let the rest 404.
- **Fallback:** in middleware, rewrite paths this app does not own to `WP_FALLBACK_ORIGIN`, keeping the query string. Never for `/api/` or `/_next/`. Off when the variable is unset. The current matcher skips paths containing a dot, so extend it to cover uploads.
- **URL test:** `scripts/check-legacy-urls.ts` requests every URL in the archived sitemaps plus every URL in the exports. Each must return 200, or one permanent redirect to a 200.

## Step 5: Switch the domain

Each change here affects the live site, so **confirm with Nikolay immediately before each one.**

1. Take a fresh archive snapshot and migrate any changes. Freeze WordPress editing.
2. Record the current Cloudflare records, for rollback. Confirm the WordPress origin answers without going through ultimateqa.com, or the fallback will loop.
3. Run the URL test against a preview with the fallback on. All must pass.
4. Remove the WordPress plugin that redirects `/` to home.ultimateqa.com.
5. Add `ultimateqa.com` and `www` to the Vercel project `ultimateqawebsite`; verify and issue the certificate.
6. Change **only** the apex and `www` records in Cloudflare. Leave the Google mail (MX, SPF) records and the `courses`, `academy` and `projects` subdomains alone.
7. Set `NEXT_PUBLIC_SERVE_ORIGIN=https://ultimateqa.com` and redeploy. Run the URL test against the live domain.
8. Once the apex is healthy, 301 `home.ultimateqa.com` and `www` to it. Submit the new sitemap in Search Console.

**Rollback:** restore the recorded DNS records and the homepage redirect; WordPress is still running.

## Step 6: Shut WordPress down, 30 days later

1. Log fallback hits during the 30 days; migrate or redirect anything people still use.
2. Turn the fallback off for a few days and recheck 404s and Search Console.
3. Confirm the archive has the database dump, missing uploads and redirects. Commit its untracked `practice-forms/` folder.
4. Nikolay cancels WPMUDev hosting. This cannot be undone.
5. Remove the fallback code and update `docs/migration-phases.md`.

## Verification

- **Every PR:** `npm run lint`, `npx tsc --noEmit`, `npm run build` (runs the Practice Page, Note My Life and new migration checks).
- **Step 1:** the three named posts play their videos; a post with gist scripts shows its code; alt text with quotes compiles.
- **Each batch:** open the preview at 1440px and 390px; compare sampled posts side by side with WordPress; confirm canonical and sitemap entries.
- **Practice Pages:** structure check passes and form POSTs still return "Thanks for contacting us", before and after the switch.
- **After the switch:** full URL test on the live domain, mail delivery, the other subdomains, then weekly Search Console checks for four weeks.

## Not included

Homepage repositioning, setting up the Substack publication, publishing the five business-owner drafts, and the LifeNotes cross-posting workflow. The newsletter form stays hidden until a real Substack URL exists.
