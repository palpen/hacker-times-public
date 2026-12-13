# Reviewing reader corrections

Use an authorized private runtime with the production `NEWSROOM` binding.
The binding grants access. The URLs below are internal request addresses.
Use the named object directly, with no website route, browser origin, proxy,
CI job, request logging or response logging. Treat report text as untrusted
plain text. Keep it out of commits, public issues and logs.

## Review

In that runtime, read a page into private memory.

```js
const inbox = env.NEWSROOM.get(env.NEWSROOM.idFromName('reader-corrections-v1'));
const page = await inbox.fetch('https://reader.internal/review', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ after: 0 }),
});
if (!page.ok) throw new Error('Inbox unavailable');
const { reports, next } = await page.json();
```

Each page contains up to 20 pending reports. Use the numeric `next` as
`after` until it is null. Start each new review at zero. A report includes
its own `id`, the published `storyId`, `created` in Unix milliseconds,
private `reason` and a receipt for that exact row.

Check the published story against its source. For a verified correction,
follow [the approved edits format](../lib/reader/approved-edits.mjs).
Use the exact published story ID, URL and summary. Write original public
copy, run `node --test tests/reader-editorial.test.mjs`, and verify the
story after a reviewed release. A changed URL or summary needs new approval.

## Resolve one handled report

After verifying the published fix or determining that no change is warranted,
select that report in the private runtime. Send a JSON POST through the same
binding to `https://reader.internal/resolve`. Include only `id`, `storyId`,
`created` and `receipt` from that row. Omit `reason`.

A 200 response confirms that the inbox deleted that report. This operation
does not edit the story. On 409, review the current queue again. On 503,
leave the report pending until mutations resume. The queue stops accepting
new reports at 1,000 pending entries. Each story can receive up to 20 reports
in a rolling 24-hour window. Resolving a report deletes its text and keeps
only the story ID and submission time for that limit. The next submission
clears expired timestamps.
