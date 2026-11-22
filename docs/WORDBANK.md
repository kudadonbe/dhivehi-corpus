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

## Crawling from the site

Editors crawl a whole website from the site's **Word bank** tab: type the address, optionally a most
pages limit (blank: every public page), and press Crawl. A browser cannot read other websites, so the
crawling is done by a **worker on the owner's PC**:

```
 site (Word bank tab) ──► crawlJobs/{id} ──► scripts/crawl-worker.ts on the PC ──► wordbank/{jobId}-{n}
   address, Stop/Resume     queued/running/…     whole site, robots.txt, 1.5 s/page      new words only, in chunks
```

**Setting up the worker (once).** Firebase console → Project settings → Service accounts → Generate
new private key; save it as `secrets/corpus-service-account.json` (never committed). Then:

```sh
pnpm crawl-worker            # [--key secrets/…json] [--delay 1500]
```

Leave it running while crawls should happen; the tab shows whether it is (a heartbeat every two
minutes). It takes one job at a time, oldest first. Stop on the site stops after the current page;
Resume carries on where it stopped (where a job stands is kept in `data/wordbank/jobs/`, not
committed). A job left running when the PC was switched off is taken up again at the next start.

**New words only.** At start the worker reads every word the corpus has: the lexicon's words and
dialect forms, and the bank. A word found on a page is kept only if it is not among them, so a word
is collected once, from whichever site has it first.

**Within the free plan.** The project is on Firebase's free Spark plan: 50,000 reads, 20,000 writes
and 20,000 deletes a day, 1 GiB stored. So the bank is kept in **chunks**, not one document per word:
`wordbank/{jobId}-{n}` holds up to 4,000 words as a map, word → `"YYYY-MM-DD|issues"`
(`src/core/words.ts`: `CHUNK_MAX`, `planChunks`, `bankValue`). The `words` map is not indexed
(`firestore.indexes.json`).

| | Costs |
|---|---|
| Crawling | One batch every 20 pages: the job's chunk or chunks and its progress, about 2 writes. A 10,000-page site: about 1,000 writes. |
| Worker start | One read per lexicon word and form, one read per bank chunk (100,000 bank words: 25 reads). |
| Heartbeat | One write every 2 minutes: 720 a day if left running all day. |
| The tab | The latest chunk (one read, again at each save), the bank's size (one aggregate read), the last 20 jobs. |

Each chunk records its job, site and date; a job records who asked for it. These are not corpus data,
so they have no `corpusHistory` entries; a word moving into the lexicon is logged there as usual.

## Words from a text

A text on this PC (a book, a translation, documents) goes into the bank the same way: only new,
unique words, and nothing of the text itself.

```sh
pnpm bank-text data/sources/dv.divehi.txt --source tanzil.net/dv.divehi --dry-run   # counts and a sample
pnpm bank-text data/sources/dv.divehi.txt --source tanzil.net/dv.divehi             # saves
```

`--source` names where the words came from; it shows on the review screen and in each lexicon
entry made from them. The run is a finished job in the Word bank tab ("pages" = lines). A Thaana
word right after a word in Arabic letters is its ending (`عالم ތަކުގެ`) and is left out. Texts go
in `data/sources/`, which git ignores: a text's licence may not allow sharing it, even when its
words may be collected.

- **2026-11-22: the Dhivehi Quran translation** (Office of the President of Maldives, `dv.divehi`
  from tanzil.net, text of 2022-05-03): 6,236 verses, 16,223 new words. Tanzil's terms allow
  non-commercial use, so the text stays on the PC; only the words are kept.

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

## Review: from the bank to the lexicon

The Word bank tab's **Review** view (`src/components/BankReview.tsx`) lists every bank word, flagged
spellings first and spelling variants (same fold) side by side. For each word, or many picked at once:

| Decision | The bank entry | The lexicon |
|---|---|---|
| **Send to the lexicon** | `date|issues|added` | a draft word with this spelling (notes: the site and date), with its history entry |
| **Fix the spelling** | `date|issues|fixed|<right spelling>` | the right spelling as a draft word, if the lexicon does not have it yet |
| **Not a word** | `date|issues|rejected` (can be put back to review) | nothing |

A word the lexicon already has (as a word or a dialect form) is only marked. A word with Arabic
letters mixed in is not sent until its spelling is fixed (the lexicon takes Thaana only). Every
reviewed word stays in the bank, so a crawl never collects it again, whatever was decided.

Writes (`reviewBank` in `src/lexicon.ts`): up to 12 lexicon words a batch (the rules read each
history entry, 20 reads a batch at most) with their bank decisions in the same batch, so the bank
and the lexicon never disagree; decisions without a lexicon word go 400 a batch. The rules let an
editor change existing entries of a chunk only, never add or remove a word.

Draft words then get their meaning, root and forms in the Lexicon tab, and are verified there.
