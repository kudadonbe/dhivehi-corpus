// Crawl Dhivehi web pages into the word bank (docs/WORDBANK.md).
//
//   node scripts/crawl-words.ts <startUrl...> [--max-pages 200] [--max-fetches N] [--delay 1500]
//                               [--same-host | --all-hosts] [--out data/wordbank/bank.json] [--known words.txt]
//
// Reads each page's visible text and keeps only its NEW Thaana words: a word already in the bank, or
// in the --known file (a word bank, a JSON array, or one word a line: the lexicon's words, say), is
// not collected again, from this site or any other. No counts; never the text, a sentence or the
// page address (a page is remembered by the SHA-256 of its URL). Polite: robots.txt
// (Allow, Disallow, Crawl-delay), one request per host every --delay ms or the Crawl-delay if longer,
// HTML only, 3 MB and 20 s per page at most, start hosts only unless --all-hosts.
//
// Resumable: an existing --out bank is loaded; a page already read is fetched again only for its
// links (up to --max-fetches requests in all, default 4 × --max-pages) and never read twice.
// --max-pages is the number of new pages read. The bank is saved every 10 pages and at the end,
// with a summary beside it (<out>.summary.json). Logic lives in src/core/words.ts and crawl.ts.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { canonicalUrl, htmlText } from '../src/core/crawl.ts'
import { emptyBank, extractWords, mergePage, parseBank, parseKnown, sortBank, summarise, urlHash, type WordBank } from '../src/core/words.ts'

import { crawl } from './crawler.ts'

/* ------------------------------------------------------------------ arguments */

function usage(msg?: string): never {
  if (msg) console.error(msg)
  console.error('usage: node scripts/crawl-words.ts <startUrl...> [--max-pages 200] [--max-fetches N] [--delay 1500] [--same-host | --all-hosts] [--out data/wordbank/bank.json] [--known words.txt]')
  process.exit(2)
}

const args = process.argv.slice(2)
const starts: string[] = []
let maxPages = 200
let maxFetches = 0
let delayMs = 1500
let allHosts = false
let out = 'data/wordbank/bank.json'
let knownPath = ''
for (let i = 0; i < args.length; i++) {
  const a = args[i]
  const num = () => {
    const n = Number(args[++i])
    if (!Number.isFinite(n) || n < 0) usage(a + ' needs a number')
    return n
  }
  if (a === '--max-pages') maxPages = num()
  else if (a === '--max-fetches') maxFetches = num()
  else if (a === '--delay') delayMs = num()
  else if (a === '--same-host') allHosts = false
  else if (a === '--all-hosts') allHosts = true
  else if (a === '--out') out = args[++i] ?? usage('--out needs a path')
  else if (a === '--known') knownPath = args[++i] ?? usage('--known needs a path')
  else if (a === '--help' || a === '-h') usage()
  else if (a.startsWith('--')) usage('unknown option ' + a)
  else {
    const u = canonicalUrl(a)
    if (!u) usage('not an http(s) page: ' + a)
    starts.push(u)
  }
}
if (!starts.length) usage()
if (!maxFetches) maxFetches = Math.max(maxPages * 4, maxPages + 10)
const summaryPath = out.replace(/\.json$/i, '') + '.summary.json'
const known = knownPath ? parseKnown(readFileSync(knownPath, 'utf8')) : new Set<string>()
if (knownPath) console.log(`known: ${known.size} words passed over (${knownPath})`)

/* ------------------------------------------------------------------ the bank on disk */

let bank: WordBank = emptyBank()
if (existsSync(out)) {
  bank = parseBank(readFileSync(out, 'utf8'))
  console.log(`resuming: ${Object.keys(bank.pages).length} pages, ${Object.keys(bank.words).length} words in ${out}`)
}

function writeAtomic(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path + '.tmp', text)
  renameSync(path + '.tmp', path)
}
function save() {
  writeAtomic(out, JSON.stringify(sortBank(bank), null, 1) + '\n')
  writeAtomic(summaryPath, JSON.stringify({ ...summarise(bank), savedAt: new Date().toISOString() }, null, 2) + '\n')
}

/* ------------------------------------------------------------------ the crawl */

const today = new Date().toISOString().slice(0, 10)
let newWords = 0
let stop = false
process.on('SIGINT', () => {
  if (stop) process.exit(130)
  stop = true
  console.log('\nstopping after this page (Ctrl+C again to quit at once)')
})

const stats = await crawl(starts, { delayMs, allHosts, maxPages, maxFetches }, {
  log: (m) => console.log(m),
  shouldStop: () => stop,
  checkpoint: () => save(),
  onPage: async (finalUrl, html) => {
    const before = bank
    bank = mergePage(bank, { urlHash: await urlHash(finalUrl), host: new URL(finalUrl).hostname, date: today, words: extractWords(htmlText(html)) }, known)
    if (bank === before) return false // read on an earlier crawl
    const added = Object.keys(bank.words).length - Object.keys(before.words).length
    newWords += added
    console.log(`+${added} new, ${Object.keys(bank.words).length} words  ${finalUrl}`)
    return true
  },
})

const s = summarise(bank)
console.log(`done: ${stats.pages} new pages read, ${newWords} new words, ${stats.fetched} fetched, ${stats.skipped} skipped, ${stats.queued} left in the queue`)
console.log(`bank: ${s.pages} pages, ${s.uniqueWords} unique words, ${s.withIssues} with issues → ${out}`)
