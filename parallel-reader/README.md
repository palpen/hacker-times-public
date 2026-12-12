# Hacker Times parallel reader

A separate Worker for the independent public reader. No production access or credentials for hackertimes.ca are required. This project has its own Sites repository, host, D1 binding and migration history. Never deploy this project to the original publisher. All edition requests to the original site are unauthenticated GETs. No DNS or original publishing changes.

## Development
From the repository root, use Node 24 and run

```sh
cd parallel-reader
npm ci
npm run build
npm test
npm run dev
```

The tests exercise the built Worker using Node's SQLite. Set `LIVE_HN=1` to verify attributed excerpts against the public item API. The dev server builds once, uses an in-memory database and listens at [localhost:4173](http://localhost:4173/). Restart it after editing source.

The public hosting manifest omits the live project ID. For a separate deployment, use a new project and a fresh D1 database bound as `DB`. Set `MAIL_ORIGIN` to the reader's public origin for links on a custom domain. The build produces `dist/server/index.js` and `dist/.openai` with the hosting manifest and migrations. After publication, add numbered migrations without regenerating the initial migration.

## Data and editorial work
Public editions are revalidated on demand. A new edition is recorded in the site's DB, including IDs that subsequently rotate off the front page. The initial archive in src/seed.mjs contains the available Nov 12 to Dec 12 UTC snapshots. Requests fall back to dated copies on source failures. Search also fills in daily archives opportunistically. Only stories actually observed by the reader or available in the source archives can be recovered.

src/editorial.mjs retains the voices of community posts, suppresses repeated and incomplete copy, and includes sourced, submission-specific rewrites. Keep a full summary in longSummary or supply approved, source-bound updates in reader_editorial. Keep the original URL, ID and input_summary exact. Include verified article dates when known. Never use submission time in place of publication time. Review reader_reports privately and remove feedback once handled. No model calls or automated claims of verification. Personal state is device-local.

## Discussion highlights
On the front page and the discussion page, rank individual top-level comments from the ten most commented stories in the edition. An article page considers its own discussion. Comments need at least 20 visible replies across the thread, at least three direct replies and at least ten other accounts. Never treat a story’s comment total as engagement on an individual comment. Counts exclude deleted or invalid subtrees and participants include the quoted writer. Hacker News does not publish comment scores.

The ranking favors breadth, gives limited extra weight to repeated exchanges and direct replies, and discounts older activity. Prefer a clear question, explanation or measurement. Excerpts are opening sentences in the writer’s words, with local links to the matching comment and story. Each /story/{storyId}?thread={commentId}#comments request fetches fresh HN and Algolia data before rendering the full comment and its replies. The thread page bypasses the edition and comment caches for conversation data. The All comments link returns to the full story discussion. This is automated selection, without fact-checking or endorsement. Cache selections for ten minutes per story in ht_resource, then recheck on demand. Skip weak or unavailable threads instead of filling a quota.

## Reading progress and RSS
The browser saves reading progress when readers reach the bottom of the front page. New headlines are highlighted on their next visit.

The public feed at /feed.xml contains the latest stories. Old section and scheduled issue links redirect to the front page. Scheduled feeds redirect to /feed.xml. Email digests are retired. The existing unsubscribe route and database migration are retained.

## Attribution
Masthead by the Manufacturing Consent project under the SIL Open Font License (assets/). The illustrated listening profile is AI-generated for this edition. Article images, reporting and comments belong to their sources. Stories link to publisher and HN, excerpts to the original comment.
