# data/wordbank

Where `pnpm crawl` writes the word bank by default: `bank.json` and `bank.summary.json`.

**A review queue, not the lexicon.** Every distinct Thaana word read from Dhivehi web pages, with
how often it was seen and what may be wrong with its spelling. Nothing here is checked. An editor
reviews a word, corrects it, and a verified word moves into the lexicon (`corpusWords`) through the
site; the bank itself is never published as the corpus.

The JSON files are **not committed** (`.gitignore`): they are working files, large and changing
with every crawl, until the bank is imported into Firestore (docs/ROADMAP.md). This README is.

## bank.json (`dhivehi-corpus/wordbank-1`)

```json
{
 "format": "dhivehi-corpus/wordbank-1",
 "version": 1,
 "pages": { "<SHA-256 hex of the page URL>": "2026-11-18" },
 "words": {
  "ދިވެހި": {
   "count": 12,
   "pages": 4,
   "sites": ["mihaaru.com"],
   "firstSeen": "2026-11-18",
   "lastSeen": "2026-11-18",
   "issues": [],
   "fold": "ދިވެހި"
  }
 }
}
```

| Field | |
|---|---|
| `pages` | Pages already counted, by SHA-256 of their URL (never the address itself), with the date. A page is counted once, however often it is crawled. |
| `words` key | The word exactly as written (NFC). This is its identity. |
| `count` | Times read over all pages. |
| `pages` (word) | Pages it was read on. |
| `sites` | Hostnames it was read on, sorted, at most 20. |
| `firstSeen`, `lastSeen` | Dates of the crawls that read it. |
| `issues` | Spelling checks (`checkWord` in `src/core/words.ts`): `orphan_sign`, `double_sign`, `bare_letter`, `ends_bare`, `arabic_mixed`, `too_long`. |
| `fold` | The word with dotted Arabic-derived letters folded onto plain ones (ޤ → ގ, ޢ → އ …), to group spelling variants. |

Keys are in code-point order, so a new crawl gives a small diff. Only words and counts are stored:
no page text, no sentences, no personal data. See docs/WORDBANK.md.
