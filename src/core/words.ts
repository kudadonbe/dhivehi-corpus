// The word bank: every distinct Thaana word read from Dhivehi web pages, each once, with spelling
// checks, waiting for editors to review (docs/WORDBANK.md). Pure logic, no Firebase, no network.
// Not the lexicon: a verified word moves into corpusWords through the editors.
//
// Self-contained (no imports) so scripts/crawl-words.ts can run it with Node's type stripping.

/* ------------------------------------------------------------------ Thaana characters */

// Thaana block U+0780 to U+07BF (as in corpus.ts). Letters (consonants) U+0780 to U+07A5 and
// U+07B1 (naa); fili (vowel signs) U+07A6 to U+07AF; sukun U+07B0. U+07B2 to U+07BF are unassigned.
export const isLetter = (c: string) => (c >= '\u0780' && c <= '\u07A5') || c === '\u07B1'
export const isFili = (c: string) => c >= '\u07A6' && c <= '\u07AF'
export const isSukun = (c: string) => c === '\u07B0'
export const isSign = (c: string) => isFili(c) || isSukun(c)

// The ligature ﷲ (U+FDF2) is written inside Dhivehi text (ޢަބްދުﷲ) and is allowed.
export const ALLAH = '\uFDF2'
// Arabic letters and marks that can stick to a Thaana word. Arabic punctuation (، ؛ ؟ ٪ ٫ ٬ ٭ ۔)
// and Arabic digits are separators, not part of a word.
// (Code points, not regex classes: Thaana signs are combining marks, which regex classes mishandle.)
const ARABIC_IN_WORD: [number, number][] = [[0x0610, 0x061a], [0x0620, 0x065f], [0x0670, 0x06d3], [0x06d5, 0x06ef], [0x06fa, 0x06ff]]
const cp = (c: string) => c.codePointAt(0) ?? 0
const isArabic = (c: string) => ARABIC_IN_WORD.some(([a, b]) => cp(c) >= a && cp(c) <= b)
const isThaana = (c: string) => cp(c) >= 0x0780 && cp(c) <= 0x07b1

// Removed before splitting: ZWNJ, ZWJ (joiners), Arabic tatweel, soft hyphen, BOM.
const INVISIBLE = new Set([0x200c, 0x200d, 0x0640, 0x00ad, 0xfeff])
// In a token: Thaana, Arabic in-word characters and the ligature. Everything else separates words.
const inToken = (c: string) => isThaana(c) || isArabic(c) || c === ALLAH

// The Thaana words of a text, in order, repeats kept. NFC first; joiners and tatweel removed;
// punctuation, spaces, Latin and digits separate words; a token with no Thaana (Arabic alone) is
// left out.
export function extractWords(text: string): string[] {
  const out: string[] = []
  let cur = ''
  const flush = () => {
    if ([...cur].some(isThaana)) out.push(cur)
    cur = ''
  }
  for (const c of text.normalize('NFC')) {
    if (INVISIBLE.has(cp(c))) continue
    if (inToken(c)) cur += c
    else flush()
  }
  flush()
  return out
}

/* ------------------------------------------------------------------ akuru */

// One written syllable: a letter and its fili or sukun. letter null: a sign with no letter of its
// own (a fault). sign null: a bare letter. A non-Thaana character (Arabic, ﷲ) is its own unit.
export interface Akuru {
  letter: string | null
  sign: string | null
}

export function splitAkuru(word: string): Akuru[] {
  const out: Akuru[] = []
  for (const c of word.normalize('NFC')) {
    const last = out[out.length - 1]
    if (isSign(c)) {
      if (last && last.letter !== null && isLetter(last.letter) && last.sign === null) last.sign = c
      else out.push({ letter: null, sign: c })
    } else {
      out.push({ letter: c, sign: null })
    }
  }
  return out
}

// Syllables, the owner's convention: from `split_thaana_word` in his Silujehun work
// (github.com/kudadonbe/ML-Eng-Test, getsentance.py). A letter starts a new unit, a fili joins the
// current unit, and a letter with sukun closes the PREVIOUS syllable (ސިލްޖަހަންޏާ → ސިލް ޖަ ހަން ޏާ,
// ޕޯސްޓް → ޕޯސްޓް). Where the Python version fails (a sukun first in the word) the sign stays a unit
// of its own; checkWord reports it as orphan_sign. A sukun on a letter that already has a fili stays
// on that letter (checkWord: double_sign).
export function splitSyllables(word: string): string[] {
  const out: string[] = []
  let bareLetter = false // the last unit is a letter with no sign yet
  for (const c of word.normalize('NFC')) {
    if (isLetter(c) || !isSign(c)) {
      out.push(c)
      bareLetter = isLetter(c)
    } else if (out.length === 0) {
      out.push(c)
      bareLetter = false
    } else if (isSukun(c) && bareLetter && out.length > 1) {
      const closing = out.pop() as string
      out[out.length - 1] += closing + c
      bareLetter = false
    } else {
      out[out.length - 1] += c
      bareLetter = false
    }
  }
  return out
}

/* ------------------------------------------------------------------ checks */

export const ISSUES = ['orphan_sign', 'double_sign', 'bare_letter', 'ends_bare', 'arabic_mixed', 'too_long'] as const
export type Issue = (typeof ISSUES)[number]
// Longer than this (in characters, signs included) is suspicious: usually two words run together.
export const MAX_WORD = 32

// Noonu (U+0782) with no sign before baa, dhaalu, daviyani or gaafu (U+0784, U+078B, U+0791, U+078E).
const PRENASAL = new Set([0x0784, 0x078b, 0x0791, 0x078e])
const prenasal = (u: Akuru, next: Akuru | undefined) =>
  u.letter === String.fromCodePoint(0x0782) && next !== undefined && next.letter !== null && PRENASAL.has(next.letter.codePointAt(0) ?? 0)

// What may be wrong with a word, as codes in ISSUES order (empty: nothing found):
//   orphan_sign  a fili or sukun with no letter before it (first in the word, or after a non-Thaana character)
//   double_sign  a second fili or sukun on a letter that already has one
//   bare_letter  a letter inside the word with neither fili nor sukun (a bare noonu before ބ ދ ޑ ގ is
//                the prenasalised stop, as in ހިނގި, އުޅަނދު, ފަނޑިޔާރު, and is not flagged)
//   ends_bare    the word ends in a letter with neither fili nor sukun
//   arabic_mixed Arabic letters or marks inside the word (ﷲ is allowed)
//   too_long     more than MAX_WORD characters
export function checkWord(word: string): Issue[] {
  const w = word.normalize('NFC')
  const found = new Set<Issue>()
  const units = splitAkuru(w)
  units.forEach((u, i) => {
    if (u.letter === null) {
      const prev = units[i - 1]
      found.add(prev && prev.letter !== null && isLetter(prev.letter) ? 'double_sign' : 'orphan_sign')
    } else if (isLetter(u.letter) && u.sign === null && !prenasal(u, units[i + 1])) {
      found.add(i === units.length - 1 ? 'ends_bare' : 'bare_letter')
    }
  })
  if ([...w].some(isArabic)) found.add('arabic_mixed')
  if ([...w].length > MAX_WORD) found.add('too_long')
  return ISSUES.filter((x) => found.has(x))
}

/* ------------------------------------------------------------------ fold */

// Dotted letters borrowed from Arabic, folded onto the plain letter they are often confused with
// (as aqd's normaliser does), so spelling variants (ޤާނޫނު / ގާނޫނު) group under one key. Only a key:
// the word as written stays the identity.
const FOLD: Record<string, string> = {
  '\u0781': '\u0790', // ށ → ސ
  '\u079D': '\u0790', // ޝ → ސ
  '\u079E': '\u0790', // ޞ → ސ
  '\u079F': '\u0790', // ޟ → ސ
  '\u0792': '\u0790', // ޒ → ސ
  '\u079B': '\u0790', // ޛ → ސ
  '\u079C': '\u0790', // ޜ → ސ
  '\u07A1': '\u0790', // ޡ → ސ
  '\u0798': '\u0790', // ޘ → ސ
  '\u0799': '\u0780', // ޙ → ހ
  '\u079A': '\u0780', // ޚ → ހ
  '\u07A0': '\u078C', // ޠ → ތ
  '\u07A2': '\u0787', // ޢ → އ
  '\u07A3': '\u078E', // ޣ → ގ
  '\u07A4': '\u078E', // ޤ → ގ
  '\u07A5': '\u0788', // ޥ → ވ
}
export function fold(word: string): string {
  return [...word.normalize('NFC')].map((c) => FOLD[c] ?? c).join('')
}

/* ------------------------------------------------------------------ the bank */

// Only new, unique words are kept (the owner, 2026-11-20): a word is stored once, when it is first
// read, and never collected again, from that site or any other. No counts, no repeated data: a
// word already in the bank, or in the known list (the lexicon's words, say), is passed over.
export const WORDBANK_FORMAT = 'dhivehi-corpus/wordbank-2'
const WORDBANK_V1 = 'dhivehi-corpus/wordbank-1'

export interface BankWord {
  site: string // hostname it was first read on
  firstSeen: string // ISO date (YYYY-MM-DD) of the crawl that first read it
  issues: Issue[] // checkWord
  fold: string // fold
}
export interface WordBank {
  format: typeof WORDBANK_FORMAT
  version: 2
  pages: Record<string, string> // SHA-256 (hex) of each read page URL → ISO date read
  words: Record<string, BankWord>
}

export const emptyBank = (): WordBank => ({ format: WORDBANK_FORMAT, version: 2, pages: {}, words: {} })

// A bank read from JSON: the right format, or an error. A wordbank-1 file (with counts) is taken
// in: each word keeps its first site and date, the counts are dropped.
export function parseBank(json: string): WordBank {
  const b = JSON.parse(json) as { format?: string; version?: number; pages?: unknown; words?: unknown }
  if (!b || typeof b.pages !== 'object' || !b.pages || typeof b.words !== 'object' || !b.words) throw new Error('not a ' + WORDBANK_FORMAT + ' file')
  if (b.format === WORDBANK_FORMAT && b.version === 2) return b as WordBank
  if (b.format === WORDBANK_V1 && b.version === 1) {
    const words: Record<string, BankWord> = {}
    for (const [w, old] of Object.entries(b.words as Record<string, { sites?: string[]; firstSeen: string }>)) {
      words[w] = { site: old.sites?.[0] ?? '', firstSeen: old.firstSeen, issues: checkWord(w), fold: fold(w) }
    }
    return { ...emptyBank(), pages: b.pages as Record<string, string>, words }
  }
  throw new Error('not a ' + WORDBANK_FORMAT + ' file')
}

// SHA-256 (hex) of a URL: a page is remembered by this, never by its address or text.
export async function urlHash(url: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export interface PageWords {
  urlHash: string // urlHash(canonical URL)
  host: string // hostname
  date: string // ISO date of the crawl, YYYY-MM-DD
  words: readonly string[] // extractWords of the page text
}

const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// Add one page's new words to the bank. A word already in the bank or in `known` is passed over,
// untouched. Returns a new bank (the old one is not changed), or the same bank when the page was
// read before: a page is never read twice.
export function mergePage(bank: WordBank, page: PageWords, known: ReadonlySet<string> = new Set()): WordBank {
  if (bank.pages[page.urlHash] !== undefined) return bank
  const words = { ...bank.words }
  for (const raw of page.words) {
    const w = raw.normalize('NFC')
    if (!w || words[w] || known.has(w)) continue
    words[w] = { site: page.host, firstSeen: page.date, issues: checkWord(w), fold: fold(w) }
  }
  return { ...bank, pages: { ...bank.pages, [page.urlHash]: page.date }, words }
}

// Words to pass over, read from a file: the lexicon download from the site (its words and their
// dialect forms), a word bank (its words), a JSON array, or one word a line.
export function parseKnown(text: string): Set<string> {
  const t = text.trim()
  let list: string[]
  const lexicon = t.startsWith('{') ? (JSON.parse(t) as { format?: string; words?: { thaana?: string; forms?: { thaana?: string }[] }[] }) : null
  if (lexicon?.format === 'dhivehi-corpus' && Array.isArray(lexicon.words)) {
    list = lexicon.words.flatMap((w) => [w.thaana ?? '', ...(w.forms ?? []).map((f) => f.thaana ?? '')])
  } else if (t.startsWith('{')) list = Object.keys(parseBank(t).words)
  else if (t.startsWith('[')) list = (JSON.parse(t) as unknown[]).filter((x): x is string => typeof x === 'string')
  else list = t.split(/\r?\n/)
  return new Set(list.map((w) => w.trim().normalize('NFC')).filter(Boolean))
}

// The bank with pages and words in code-point order, for stable diffs.
export function sortBank(bank: WordBank): WordBank {
  const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.keys(o).sort(byCodePoint).map((k) => [k, o[k]])) as Record<string, T>
  return { format: bank.format, version: bank.version, pages: sorted(bank.pages), words: sorted(bank.words) }
}

export interface BankSummary {
  format: typeof WORDBANK_FORMAT
  pages: number
  uniqueWords: number
  withIssues: number
  issues: Record<Issue, number>
  folds: number // distinct fold keys
}

export function summarise(bank: WordBank): BankSummary {
  const issues = Object.fromEntries(ISSUES.map((x) => [x, 0])) as Record<Issue, number>
  let withIssues = 0
  const folds = new Set<string>()
  for (const w of Object.values(bank.words)) {
    if (w.issues.length) withIssues++
    for (const x of w.issues) issues[x]++
    folds.add(w.fold)
  }
  return { format: bank.format, pages: Object.keys(bank.pages).length, uniqueWords: Object.keys(bank.words).length, withIssues, issues, folds: folds.size }
}

/* ------------------------------------------------------------------ the bank in Firestore */

// In Firestore the bank is kept in chunks, to stay well inside the free plan's daily reads and
// writes: wordbank/{jobId}-{n} holds up to CHUNK_MAX words as a map, word → "YYYY-MM-DD|issues".
// One write saves a batch of new words; reading the whole bank costs one read per chunk.
// (Firestore allows 20,000 fields and 1 MiB a document: 4,000 short entries stay far below both.)
export const CHUNK_MAX = 4000

// A bank word's entry: "YYYY-MM-DD|issues" while it waits for review, then "…|state|fix" once an
// editor has decided: added (pushed to the lexicon), fixed (misspelled; fix is the right spelling,
// pushed to the lexicon if new) or rejected (not a word). A reviewed word stays in the bank, so it
// is never collected again.
export const BANK_STATES = ['', 'added', 'fixed', 'rejected'] as const
export type BankState = (typeof BANK_STATES)[number]
export interface BankEntry { firstSeen: string; issues: Issue[]; state: BankState; fix: string }

export function bankValue(firstSeen: string, issues: readonly Issue[], state: BankState = '', fix = ''): string {
  const v = firstSeen + '|' + issues.join(',')
  return state ? v + '|' + state + (fix ? '|' + fix : '') : v
}
export function parseBankValue(v: string): BankEntry {
  const [firstSeen = '', codes = '', state = '', fix = ''] = String(v).split('|')
  return {
    firstSeen,
    issues: codes.split(',').filter((x): x is Issue => (ISSUES as readonly string[]).includes(x)),
    state: (BANK_STATES as readonly string[]).includes(state) ? (state as BankState) : '',
    fix,
  }
}
export const chunkId = (jobId: string, n: number) => `${jobId}-${String(n).padStart(3, '0')}`

export interface ChunkPlan {
  id: string
  n: number
  fresh: boolean // a new chunk (created), or more words in the open one
  words: string[]
}

// Where a job's new words go: first the job's open chunk (if it has room), then new chunks of at
// most `max` words each. `open` is the job's latest chunk.
export function planChunks(jobId: string, open: { n: number; count: number } | null, words: readonly string[], max = CHUNK_MAX): ChunkPlan[] {
  const plans: ChunkPlan[] = []
  let rest = [...words]
  let n = open ? open.n : 0
  if (open && open.count < max && rest.length) {
    const take = rest.slice(0, max - open.count)
    plans.push({ id: chunkId(jobId, n), n, fresh: false, words: take })
    rest = rest.slice(take.length)
  }
  while (rest.length) {
    n++
    plans.push({ id: chunkId(jobId, n), n, fresh: true, words: rest.slice(0, max) })
    rest = rest.slice(max)
  }
  return plans
}

/* ------------------------------------------------------------------ review */

export interface BankChunk { id: string; site: string; words: Record<string, string> }
export interface ReviewItem extends BankEntry {
  word: string
  chunkId: string
  site: string
  fold: string
  inLexicon: boolean // already a lexicon word (or a form): nothing to push
  variants: string[] // other words with the same fold, in the bank or the lexicon
}

// Every bank word with its review state, for the review screen. Flagged words first, then words
// with spelling variants, then the rest; within each, grouped by fold so variants sit together.
export function reviewQueue(chunks: readonly BankChunk[], lexicon: ReadonlySet<string>): ReviewItem[] {
  const byFold = new Map<string, Set<string>>()
  const note = (w: string) => {
    const f = fold(w)
    let set = byFold.get(f)
    if (!set) byFold.set(f, (set = new Set()))
    set.add(w)
  }
  for (const w of lexicon) note(w)
  const items: ReviewItem[] = []
  for (const c of chunks) {
    for (const [word, v] of Object.entries(c.words)) {
      note(word)
      items.push({ word, chunkId: c.id, site: c.site, fold: fold(word), inLexicon: lexicon.has(word), variants: [], ...parseBankValue(v) })
    }
  }
  for (const it of items) it.variants = [...(byFold.get(it.fold) ?? [])].filter((w) => w !== it.word).sort(byCodePoint)
  const rank = (it: ReviewItem) => (it.issues.length ? 0 : it.variants.length ? 1 : 2)
  return items.sort((a, b) => rank(a) - rank(b) || byCodePoint(a.fold, b.fold) || byCodePoint(a.word, b.word))
}

export type ReviewFilter = 'todo' | 'flagged' | 'added' | 'fixed' | 'rejected'
export function reviewFilter(it: ReviewItem, f: ReviewFilter): boolean {
  if (f === 'todo') return it.state === ''
  if (f === 'flagged') return it.state === '' && it.issues.length > 0
  return it.state === f
}

// What pushing a word to the lexicon takes: the spelling to add (the fix, if it was misspelled), or
// null when the lexicon has it already (then the bank word is only marked). Arabic letters mixed in
// cannot go into the lexicon (its rules take Thaana only): fix the spelling first.
export function pushSpelling(word: string, fix: string, lexicon: ReadonlySet<string>): string | null | 'not_thaana' {
  const target = (fix || word).normalize('NFC').trim()
  if (lexicon.has(target)) return null
  if (checkWord(target).includes('arabic_mixed')) return 'not_thaana'
  return target
}

