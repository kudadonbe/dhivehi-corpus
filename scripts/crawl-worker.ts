// The crawl worker: runs on the owner's PC and does the crawls editors start from the site (the
// Word bank tab). docs/WORDBANK.md, "Crawling from the site".
//
//   pnpm crawl-worker [--key secrets/corpus-service-account.json] [--delay 1500]
//
// Watches crawlJobs in Firestore. A queued job is crawled whole: every public page of that site
// (robots.txt obeyed, one request every --delay ms). Each NEW Thaana word goes once into
// wordbank/{word}; a word already in the word bank or the lexicon (words and dialect forms) is not
// collected again. No counts, no page text, no page addresses. Progress goes to the job as it runs;
// the site can stop a job and resume it later (where it stands is kept in data/wordbank/jobs/).
// Writes with firebase-admin, so the rules do not apply: the key never enters the repo (secrets/).
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { FieldValue, type DocumentReference } from 'firebase-admin/firestore'
import { canonicalUrl, htmlText } from '../src/core/crawl.ts'
import { bankValue, checkWord, extractWords } from '../src/core/words.ts'
import { addChunkWrites, DEFAULT_KEY, loadKnown as loadKnownFrom, openCorpus, type Known } from './bank-store.ts'
import { crawl, type CrawlState } from './crawler.ts'

/* ------------------------------------------------------------------ arguments */

const args = process.argv.slice(2)
let keyPath = DEFAULT_KEY
let delayMs = 1500
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--key') keyPath = args[++i] ?? ''
  else if (args[i] === '--delay') delayMs = Number(args[++i])
  else {
    console.error('usage: pnpm crawl-worker [--key secrets/corpus-service-account.json] [--delay 1500]')
    process.exit(2)
  }
}
if (!Number.isFinite(delayMs) || delayMs < 500) delayMs = 1500
const db = openCorpus(keyPath)

/* ------------------------------------------------------------------ known words */

// Every word the corpus already has: the lexicon's words and their dialect forms, and the bank.
// The bank is read chunk by chunk (one read per CHUNK_MAX words), and each job's latest chunk is
// remembered so its new words go on filling it.
let bank: Known = { words: new Set(), openChunk: new Map() }
const known = { has: (w: string) => bank.words.has(w), add: (w: string) => bank.words.add(w) }
async function loadKnown() {
  bank = await loadKnownFrom(db)
}

/* ------------------------------------------------------------------ where a job stands (local) */

const JOBS_DIR = 'data/wordbank/jobs'
const statePath = (id: string) => `${JOBS_DIR}/${id}.json`
function saveState(id: string, s: CrawlState) {
  mkdirSync(JOBS_DIR, { recursive: true })
  writeFileSync(statePath(id) + '.tmp', JSON.stringify(s))
  renameSync(statePath(id) + '.tmp', statePath(id))
}
function loadState(id: string): CrawlState | undefined {
  try {
    return JSON.parse(readFileSync(statePath(id), 'utf8')) as CrawlState
  } catch {
    return undefined
  }
}

/* ------------------------------------------------------------------ heartbeat */

// The site shows whether a worker is running: crawlWorker/pc.lastSeen, every 2 minutes (720
// writes a day at most, kept low for the free plan's 20,000).
const beat = () => db.doc('crawlWorker/pc').set({ lastSeen: FieldValue.serverTimestamp() }, { merge: true }).catch(() => {})
void beat()
setInterval(beat, 120_000)

/* ------------------------------------------------------------------ a job */

interface Job {
  url: string
  maxPages?: number
  status: string
  stopRequested?: boolean
  pagesRead?: number
  newWords?: number
}

const stopFlags = new Map<string, boolean>()

async function runJob(ref: DocumentReference, job: Job) {
  const id = ref.id
  const start = canonicalUrl(job.url)
  if (!start) {
    await ref.update({ status: 'failed', error: 'not an http(s) address', updatedAt: FieldValue.serverTimestamp() })
    return
  }
  const site = new URL(start).hostname
  const resumed = loadState(id)
  let pagesRead = job.pagesRead ?? 0
  let newWords = job.newWords ?? 0
  const today = new Date().toISOString().slice(0, 10)
  console.log(`${resumed ? 'resume' : 'start'} ${id} ${start}`)
  await ref.update({ status: 'running', site, error: FieldValue.delete(), startedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() })

  // New words wait here and are saved in one batch at each checkpoint (every 20 pages): the chunk
  // writes and the job's progress together, a handful of writes for hundreds of words.
  let pending: string[] = []
  const pendingValue = new Map<string, string>()
  const flush = async (progress: Record<string, unknown>) => {
    const batch = db.batch()
    addChunkWrites(db, batch, bank, id, site, new Map(pending.map((w) => [w, pendingValue.get(w) as string])))
    batch.update(ref, { ...progress, updatedAt: FieldValue.serverTimestamp() })
    await batch.commit()
    pending = []
    pendingValue.clear()
  }

  try {
    const stats = await crawl([start], { delayMs, allHosts: false, maxPages: job.maxPages || Infinity, maxFetches: Infinity }, {
      log: (m) => console.log(m),
      shouldStop: () => stopFlags.get(id) === true,
      checkpoint: async (state, s) => {
        await flush({ pagesRead, newWords, queued: s.queued, fetched: s.fetched })
        saveState(id, state) // only after the words are saved: a crash re-reads those pages
      },
      onPage: (finalUrl, html) => {
        pagesRead++
        let added = 0
        for (const raw of extractWords(htmlText(html))) {
          const w = raw.normalize('NFC')
          if (!w || known.has(w)) continue
          known.add(w)
          added++
          pending.push(w)
          pendingValue.set(w, bankValue(today, checkWord(w)))
        }
        newWords += added
        console.log(`${pagesRead} +${added} new (${newWords})  ${finalUrl}`)
        return true
      },
    }, resumed, 20)
    const stopped = stopFlags.get(id) === true && !stats.finished
    await ref.update({
      status: stopped ? 'stopped' : 'done', pagesRead, newWords, queued: stats.queued, fetched: stats.fetched,
      updatedAt: FieldValue.serverTimestamp(), ...(stopped ? {} : { finishedAt: FieldValue.serverTimestamp() }),
    })
    if (!stopped && existsSync(statePath(id))) unlinkSync(statePath(id))
    console.log(`${stopped ? 'stopped' : 'done'} ${id}: ${pagesRead} pages, ${newWords} new words`)
  } catch (e) {
    await flush({}).catch(() => {}) // keep what was found
    await ref.update({ status: 'failed', error: String((e as Error).message ?? e).slice(0, 300), pagesRead, newWords, updatedAt: FieldValue.serverTimestamp() })
    console.log(`failed ${id}: ${(e as Error).message}`)
  } finally {
    stopFlags.delete(id)
  }
}

/* ------------------------------------------------------------------ the loop */

// One job at a time, oldest first. A job left "running" (the PC was switched off) is taken up again.
let current: string | null = null
const waiting = new Map<string, { ref: DocumentReference; job: Job; at: number }>()

async function next() {
  if (current || !waiting.size) return
  const [id, w] = [...waiting.entries()].sort((a, b) => a[1].at - b[1].at)[0]
  waiting.delete(id)
  current = id
  try {
    await runJob(w.ref, w.job)
  } finally {
    current = null
    void next()
  }
}

await loadKnown()
console.log('waiting for crawls from the site (Ctrl+C to quit)')
db.collection('crawlJobs').where('status', 'in', ['queued', 'running']).onSnapshot((snap) => {
  for (const d of snap.docs) {
    const job = d.data() as Job
    if (job.stopRequested) stopFlags.set(d.id, true)
    if (job.stopRequested && waiting.has(d.id)) {
      waiting.delete(d.id)
      void d.ref.update({ status: 'stopped', updatedAt: FieldValue.serverTimestamp() })
    } else if (!job.stopRequested && !waiting.has(d.id) && d.id !== current) {
      waiting.set(d.id, { ref: d.ref, job, at: d.get('requestedAt')?.toMillis?.() ?? 0 })
    }
  }
  void next()
}, (e) => console.error('cannot watch crawlJobs:', e.message))

process.on('SIGINT', () => {
  console.log('\nquitting: a running crawl carries on where it stopped next time')
  process.exit(0)
})
