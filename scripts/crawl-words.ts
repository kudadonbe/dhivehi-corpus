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
import { canonicalUrl, htmlLinks, htmlText, metaRobots, parseRobots, robotsAllows, siteOf, type Robots } from '../src/core/crawl.ts'
import { emptyBank, extractWords, mergePage, parseBank, parseKnown, sortBank, summarise, urlHash, type WordBank } from '../src/core/words.ts'

const PRODUCT = 'dhivehi-corpus-wordbank'
const USER_AGENT = PRODUCT + '/0.1 (+https://github.com/kudadonbe/dhivehi-corpus)'
const MAX_BYTES = 3 * 1024 * 1024
const TIMEOUT_MS = 20_000
const SAVE_EVERY = 10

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
const startSites = new Set(starts.map((u) => siteOf(new URL(u).hostname)))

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

/* ------------------------------------------------------------------ polite fetching */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const nextAt = new Map<string, number>() // host → earliest time of its next request
const robotsCache = new Map<string, Robots>()

async function wait(host: string, gapMs: number) {
  const t = nextAt.get(host) ?? 0
  const now = Date.now()
  if (t > now) await sleep(t - now)
  nextAt.set(host, Date.now() + gapMs)
}

// Read a body up to MAX_BYTES; null if it is larger.
async function readCapped(res: Response): Promise<Uint8Array | null> {
  const len = Number(res.headers.get('content-length') ?? 0)
  if (len > MAX_BYTES) {
    await res.body?.cancel()
    return null
  }
  if (!res.body) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of res.body as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength
    if (size > MAX_BYTES) return null
    chunks.push(chunk)
  }
  const buf = new Uint8Array(size)
  let o = 0
  for (const c of chunks) {
    buf.set(c, o)
    o += c.byteLength
  }
  return buf
}

function decode(bytes: Uint8Array, contentType: string): string {
  const cs = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1] ?? 'utf-8'
  try {
    return new TextDecoder(cs).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

async function get(url: string, accept: string) {
  return fetch(url, {
    headers: { 'user-agent': USER_AGENT, accept, 'accept-language': 'dv,en;q=0.5' },
    redirect: 'follow',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
}

async function robotsFor(origin: string): Promise<Robots> {
  const cached = robotsCache.get(origin)
  if (cached) return cached
  let r: Robots = { rules: [], crawlDelay: null }
  try {
    await wait(new URL(origin).host, delayMs)
    const res = await get(origin + '/robots.txt', 'text/plain')
    if (res.ok) {
      const bytes = await readCapped(res)
      if (bytes) r = parseRobots(decode(bytes, res.headers.get('content-type') ?? ''), PRODUCT)
    } else if (res.status === 401 || res.status === 403) {
      r = { rules: [{ allow: false, path: '/' }], crawlDelay: null } // treat as "keep out"
      await res.body?.cancel()
    } else {
      await res.body?.cancel()
    }
  } catch {
    // unreachable robots.txt: no rules, as is usual
  }
  robotsCache.set(origin, r)
  return r
}

const onSite = (u: URL) => allHosts || startSites.has(siteOf(u.hostname))

/* ------------------------------------------------------------------ the crawl */

const queue: string[] = [...new Set(starts)]
const seen = new Set<string>(queue)
let fetched = 0
let counted = 0
let newWords = 0
let skipped = 0
const today = new Date().toISOString().slice(0, 10)

let stop = false
process.on('SIGINT', () => {
  if (stop) process.exit(130)
  stop = true
  console.log('\nstopping after this page (Ctrl+C again to quit at once)')
})

while (queue.length && counted < maxPages && fetched < maxFetches && !stop) {
  const url = queue.shift() as string
  const u = new URL(url)
  const robots = await robotsFor(u.origin)
  if (!robotsAllows(robots, u.pathname + u.search)) {
    skipped++
    continue
  }
  await wait(u.host, Math.max(delayMs, (robots.crawlDelay ?? 0) * 1000))
  fetched++
  let html: string
  let finalUrl = url
  try {
    const res = await get(url, 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1')
    const ct = res.headers.get('content-type') ?? ''
    if (res.url) finalUrl = canonicalUrl(res.url) ?? url
    if (!res.ok || !/^(text\/html|application\/xhtml\+xml)\b/i.test(ct) || !onSite(new URL(finalUrl))) {
      await res.body?.cancel()
      skipped++
      console.log(`skip ${res.status} ${ct.split(';')[0] || '?'} ${url}`)
      continue
    }
    const bytes = await readCapped(res)
    if (!bytes) {
      skipped++
      console.log(`skip too large ${url}`)
      continue
    }
    html = decode(bytes, ct)
  } catch (e) {
    skipped++
    console.log(`skip error ${(e as Error).name} ${url}`)
    continue
  }

  const meta = metaRobots(html)
  if (!meta.nofollow) {
    for (const link of htmlLinks(html, finalUrl)) {
      if (seen.has(link) || !onSite(new URL(link))) continue
      seen.add(link)
      queue.push(link)
    }
  }
  if (meta.noindex) continue

  const before = bank
  const hash = await urlHash(finalUrl)
  if (finalUrl !== url) seen.add(finalUrl)
  bank = mergePage(bank, { urlHash: hash, host: new URL(finalUrl).hostname, date: today, words: extractWords(htmlText(html)) }, known)
  if (bank === before) continue // read on an earlier crawl
  counted++
  const added = Object.keys(bank.words).length - Object.keys(before.words).length
  newWords += added
  console.log(`${counted}/${maxPages} +${added} new, ${Object.keys(bank.words).length} words  ${finalUrl}`)
  if (counted % SAVE_EVERY === 0) save()
}

save()
const s = summarise(bank)
console.log(`done: ${counted} new pages read, ${newWords} new words, ${fetched} fetched, ${skipped} skipped, ${queue.length} left in the queue`)
console.log(`bank: ${s.pages} pages, ${s.uniqueWords} unique words, ${s.withIssues} with issues → ${out}`)
