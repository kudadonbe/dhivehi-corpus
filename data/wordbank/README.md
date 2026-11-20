# data/wordbank

Where `pnpm crawl` writes the word bank by default: `bank.json` and `bank.summary.json`.

**A review queue, not the lexicon.** Every new, unique Thaana word read from Dhivehi web pages,
each kept once (when first found), with what may be wrong with its spelling. Nothing here is
checked. An editor reviews a word, corrects it, and a verified word moves into the lexicon
(`corpusWords`) through the site; the bank itself is never published as the corpus.

The JSON files are **not committed** (`.gitignore`): they are working files, large and changing
with every crawl, until the bank is imported into Firestore (docs/ROADMAP.md). This README is.

## bank.json (`dhivehi-corpus/wordbank-2`)

```json
{
 "format": "dhivehi-corpus/wordbank-2",
 "version": 2,
 "pages": { "<SHA-256 hex of the page URL>": "2026-11-18" },
 "words": {
  "ދިވެހި": {
   "site": "mihaaru.com",
   "firstSeen": "2026-11-18",
   "issues": [],
   "fold": "ދިވެހި"
  }
 }
}
```

| Field | |
|---|---|
| `pages` | Pages already read, by SHA-256 of their URL (never the address itself), with the date. A page is read once, however often it is crawled. |
| `words` key | The word exactly as written (NFC). This is its identity. |
| `site`, `firstSeen` | Where and when it was first found. A word found again, on any site, is not collected again: nothing changes. |
| `issues` | Spelling checks (`checkWord` in `src/core/words.ts`): `orphan_sign`, `double_sign`, `bare_letter`, `ends_bare`, `arabic_mixed`, `too_long`. |
| `fold` | The word with dotted Arabic-derived letters folded onto plain ones (ޤ → ގ, ޢ → އ …), to group spelling variants. |

Keys are in code-point order, so a new crawl gives a small diff. Only new words are stored: no
counts, no page text, no sentences, no personal data. A `wordbank-1` file (with counts) is read and
converted: each word keeps its first site and date. See docs/WORDBANK.md.
