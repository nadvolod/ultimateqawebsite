# Working in this repository

Vocabulary (Post, Blog, Engineering Library, Topic, Goal, CTA) is in `GLOSSARY.md`. The migration plan is in `docs/`. Nothing reaches the live site until Nikolay merges the pull request.

## Every Post must be SEO and AEO optimized

This applies to every new Post in `content/posts/` and `content/drafts/`. AEO means answer engine optimization: writing so that AI assistants and search answer boxes can quote the page. `npm run check:seo` (`scripts/check-seo.ts`, run before every build) enforces the checkable parts for Posts written for this site and dated on or after 2026-12-21. Migrated Legacy Posts and Note My Life updates have their own checks.

**Front matter**

- `title`: at most 60 characters, containing the words people would search for, not only a hook. `seoTitle`, if set, is also at most 60 characters.
- `description`: 70 to 160 characters. It's the search snippet, so say what the reader gets.
- `image` and `imageAlt`: a PNG or JPEG at 1200×675. It's also the image shown when the link is shared, and LinkedIn and X don't reliably show WebP.
- `faq`: at least three `question` and `answer` pairs. Each question ends with "?" and is something people actually ask. Each answer is plain text, at most 320 characters, and complete on its own. The page shows them under the body and sends them to search engines as FAQPage data.
- `event`: required when the Post announces an event (`name`, `startDate`, `endDate`, `ticketUrl`, `organizer`). Times are ISO 8601 with a UTC offset. The page sends it as schema.org Event data.
- `canonical`: set it when the same Post is also published on another site (usually nikolayspeaks.com), and point it at the original. Two sites claiming the same text split its ranking.

**Body**

- Open with a plain paragraph of at least 80 characters that answers the Post's main question directly: what, who, when and why.
- Use at least two `##` sections. Phrase headings the way people search, as questions where it fits.
- Write every date with its year ("January 16, 2027"). AI tools can't tell which year a bare date means.
- Give every image, including each `<Figure>`, alt text that describes what it shows, including any words in it.
- Keep paragraphs to one to three sentences so the Post reads well on a phone.
- Name people, companies and products in full the first time (Nikolay Advolodkin, Temporal, Packt).

Every Post page also sends BlogPosting data built from its front matter (`structuredData()` in `src/lib/seo.ts`).
