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
import { cert, initializeApp } from 'firebase-admin/app'
import { FieldValue, getFirestore, type DocumentReference } from 'firebase-admin/firestore'
import { canonicalUrl, htmlText } from '../src/core/crawl.ts'
import { bankValue, checkWord, extractWords, planChunks } from '../src/core/words.ts'
import { crawl, type CrawlState } from './crawler.ts'

/* ------------------------------------------------------------------ arguments */

const args = process.argv.slice(2)
let keyPath = 'secrets/corpus-service-account.json'
let delayMs = 1500
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--key') keyPath = args[++i] ?? ''
  else if (args[i] === '--delay') delayMs = Number(args[++i])
  else {
    console.error('usage: pnpm crawl-worker [--key secrets/corpus-service-account.json] [--delay 1500]')
    process.exit(2)
  }
}
if (!existsSync(keyPath)) {
  console.error(`no service-account key at ${keyPath}: see docs/WORDBANK.md, "Crawling from the site"`)
  process.exit(2)
}
if (!Number.isFinite(delayMs) || delayMs < 500) delayMs = 1500

const key = JSON.parse(readFileSync(keyPath, 'utf8')) as { project_id?: string }
if (key.project_id !== 'kd-dhivehi-corpus') {
  console.error(`the key is for project ${key.project_id ?? '?'}, not kd-dhivehi-corpus`)
  process.exit(2)
}
const db = getFirestore(initializeApp({ credential: cert(keyPath) }))

/* ------------------------------------------------------------------ known words */

// Every word the corpus already has: the lexicon's words and their dialect forms, and the bank.
// The bank is read chunk by chunk (one read per CHUNK_MAX words), and each job's latest chunk is
// remembered so its new words go on filling it.
const known = new Set<string>()
const openChunk = new Map<string, { n: number; count: number }>() // jobId → its latest chunk
async function loadKnown() {
  const [words, forms, bank] = await Promise.all([
    db.collection('corpusWords').select('thaana').get(),
    db.collectionGroup('forms').select('thaana').get(),
    db.collection('wordbank').get(),
  ])
  for (const d of [...words.docs, ...forms.docs]) {
    const t = String(d.get('thaana') ?? '').normalize('NFC').trim()
    if (t) known.add(t)
  }
  let inBank = 0
  for (const d of bank.docs) {
    const map = (d.get('words') ?? {}) as Record<string, string>
    for (const w of Object.keys(map)) known.add(w)
    inBank += Object.keys(map).length
    const jobId = String(d.get('jobId') ?? '')
    const n = Number(d.get('n') ?? 0)
    if (jobId && n >= (openChunk.get(jobId)?.n ?? 0)) openChunk.set(jobId, { n, count: Object.keys(map).length })
  }
  console.log(`known: ${known.size} words (${words.size} lexicon words, ${forms.size} forms, ${inBank} in the bank in ${bank.size} chunks)`)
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
    for (const plan of planChunks(id, openChunk.get(id) ?? null, pending)) {
      const words = Object.fromEntries(plan.words.map((w) => [w, pendingValue.get(w) as string]))
      const chunk = db.collection('wordbank').doc(plan.id)
      if (plan.fresh) batch.create(chunk, { jobId: id, n: plan.n, site, count: plan.words.length, words, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() })
      else batch.set(chunk, { count: FieldValue.increment(plan.words.length), words, updatedAt: FieldValue.serverTimestamp() }, { merge: true })
      openChunk.set(id, { n: plan.n, count: (plan.fresh ? 0 : (openChunk.get(id)?.count ?? 0)) + plan.words.length })
    }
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
