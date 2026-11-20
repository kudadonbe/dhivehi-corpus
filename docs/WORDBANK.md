# Word bank

The word bank collects every **new, unique** Thaana word found on Dhivehi websites, so editors can
review the words and correct misspellings. A word is kept once, when it is first found: a word
already in the bank, or in the lexicon, is not collected again from any site. No counts, no repeated
data. It is a review queue: a word in the bank is not verified and
not part of the lexicon until an editor moves it into `corpusWords`.

```
 Dhivehi sites ──► scripts/crawl-words.ts ──► data/wordbank/bank.json ──► (next) Firestore import
                   (robots.txt, 1.5 s/host)    new words only               + review screen ──► corpusWords
```

## Running a crawl

```sh
pnpm crawl https://mihaaru.com/ --max-pages 200
node scripts/crawl-words.ts <startUrl...> [--max-pages 200] [--max-fetches N] [--delay 1500]
                            [--same-host | --all-hosts] [--out data/wordbank/bank.json] [--known words.txt]
```

| Option | |
|---|---|
| `--max-pages` | New pages to read (default 200). |
| `--max-fetches` | Requests in all, read pages included (default 4 × `--max-pages`). |
| `--delay` | Milliseconds between two requests to one host (default 1500); a longer robots.txt `Crawl-delay` wins. |
| `--same-host` | Stay on the start hosts, `www.` or not (the default). `--all-hosts` follows links anywhere: use with care. |
| `--out` | The bank file (default `data/wordbank/bank.json`); the summary goes beside it as `<name>.summary.json`. |
| `--known` | Words to pass over, never collected: the lexicon download from the site (Lexicon → download; its words and dialect forms), a word bank, a JSON array of words, or one word a line. |

Node 24 runs the TypeScript script directly (type stripping); the logic is in `src/core/words.ts`
and `src/core/crawl.ts`, unit tested, and the script is type-checked by `pnpm build`.

**Polite.** User agent `dhivehi-corpus-wordbank/0.1 (+https://github.com/kudadonbe/dhivehi-corpus)`,
no email or personal details. robots.txt is read per host (the `dhivehi-corpus-wordbank` group, else
`*`; Allow, Disallow with `*` and `$`, Crawl-delay; a 401/403 robots.txt means keep out). Pages with
`<meta name="robots" content="noindex">` are not read, `nofollow` links are not followed. Only
http(s) and `text/html`; images, PDFs and other files are never fetched; 20 s timeout and 3 MB
per page. Breadth first, each URL once.

**Resumable.** An existing bank is loaded first. A page already read (its URL hash is in
`pages`) is fetched again only for its links and never read twice. The bank is saved every 10
pages and at the end; Ctrl+C stops after the current page and saves.

## What is stored

Only new words: per word the site and date it was first found, its spelling issues and fold key;
per page only the SHA-256 of its URL. A word found again, on any site, changes nothing. No page text, no
sentences, no addresses, no personal data: the source sites keep their copyright, the bank holds
only the words. The format is in `data/wordbank/README.md`. The bank files are not committed.

## Words and checks (`src/core/words.ts`)

- **Words** (`extractWords`): runs of Thaana (U+0780 to U+07B1) after NFC; ZWNJ, ZWJ, tatweel and
  soft hyphens removed; punctuation (، ؛ ؟ …), spaces, Latin and digits separate words. Arabic
  letters stuck to a Thaana word stay in it (to be flagged); Arabic alone is left out. ﷲ is allowed.
- **Syllables** (`splitSyllables`): the owner's convention, from `split_thaana_word` in his
  Silujehun work (`github.com/kudadonbe/ML-Eng-Test`, `getsentance.py`): a letter starts a unit, a
  fili joins it, and a letter with sukun closes the previous syllable: ސިލްޖަހަންޏާ → ސިލް ޖަ ހަން
  ޏާ, ޕޯސްޓް → ޕޯސްޓް. A sukun first in the word (where the Python version fails) is its own unit and
  is reported as `orphan_sign`. `splitAkuru` gives the per-letter view (letter + its fili or sukun).
- **Checks** (`checkWord`), codes for the review screen:

| Code | Means | Example |
|---|---|---|
| `orphan_sign` | A fili or sukun with no letter before it | a word starting with ަ |
| `double_sign` | Two signs on one letter | ކުރިއަަށް |
| `bare_letter` | A letter inside the word with no fili or sukun (a bare ނ before ބ ދ ޑ ގ is the prenasalised stop and passes: ހިނގި, ފަނޑިޔާރު) | ކޓު |
| `ends_bare` | The word ends in a bare letter | ކޯޓ, abbreviations like ޑރ |
| `arabic_mixed` | Arabic letters or marks inside the word (ﷲ allowed) | |
| `too_long` | More than 32 characters: usually words run together | |

- **Fold** (`fold`): ށ ޝ ޞ ޟ ޒ ޛ ޜ ޡ ޘ → ސ, ޙ ޚ → ހ, ޠ → ތ, ޢ → އ, ޣ ޤ → ގ, ޥ → ވ, as aqd's
  normaliser, so ޤާނޫނު and ގާނޫނު share a key. Only a grouping key: the written word stays the identity.

## Next

Import the bank into Firestore (a review collection, every write with its history entry) and a
review screen: words by issue and by fold group; an editor corrects a word or
moves it into `corpusWords`. Both need a rules change, reviewed with the project lead.
