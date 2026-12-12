/**
 * Public copy only. Review reader_reports privately in reader-corrections-v1.
 * Check the original source before writing a correction. Never paste a report,
 * contact information, private deliberations or draft edits into this file.
 *
 * For each reviewed revision copy id, url and summary from the published
 * /api/edition story into storyId, sourceUrl and inputSummary verbatim (including
 * whitespace). Set approved to true. Include at least one public field:
 *   correction          plain text, up to 600 characters
 *   longSummary         complete context, up to 1,800 characters
 *   articlePublishedAt  publisher's ISO date or timestamp with timezone
 *   articleUpdatedAt    publisher's ISO date or timestamp with timezone
 *
 * Keep one entry per exact revision. Run node --test tests/reader-editorial.test.mjs
 * and release through the usual reviewed PR. A different summary or URL requires
 * a new review. Removing a record withdraws that overlay on the next release.
 * Saved editions and the private reports database are never changed by the reader.
 */
export const approvedEdits = Object.freeze([]);
