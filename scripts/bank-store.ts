// The word bank in Firestore, for the scripts that fill it (crawl-worker.ts, bank-text.ts):
// what the corpus already knows, and saving new words into chunks of up to CHUNK_MAX.
// docs/WORDBANK.md. Uses firebase-admin: the key never enters the repo (secrets/).
import { existsSync, readFileSync } from 'node:fs'
import { cert, initializeApp } from 'firebase-admin/app'
import { FieldValue, getFirestore, type Firestore, type WriteBatch } from 'firebase-admin/firestore'
import { planChunks } from '../src/core/words.ts'

export const DEFAULT_KEY = 'secrets/corpus-service-account.json'

// Firestore for kd-dhivehi-corpus, or exit with a message.
export function openCorpus(keyPath: string): Firestore {
  if (!existsSync(keyPath)) {
    console.error(`no service-account key at ${keyPath}: see docs/WORDBANK.md, "Crawling from the site"`)
    process.exit(2)
  }
  const key = JSON.parse(readFileSync(keyPath, 'utf8')) as { project_id?: string }
  if (key.project_id !== 'kd-dhivehi-corpus') {
    console.error(`the key is for project ${key.project_id ?? '?'}, not kd-dhivehi-corpus`)
    process.exit(2)
  }
  return getFirestore(initializeApp({ credential: cert(keyPath) }))
}

export interface Known {
  words: Set<string> // the lexicon's words and dialect forms, and every word in the bank
  openChunk: Map<string, { n: number; count: number }> // jobId → its latest chunk
}

// Every word the corpus already has. The bank costs one read per chunk of CHUNK_MAX words.
export async function loadKnown(db: Firestore): Promise<Known> {
  const known: Known = { words: new Set(), openChunk: new Map() }
  const [words, forms, bank] = await Promise.all([
    db.collection('corpusWords').select('thaana').get(),
    db.collectionGroup('forms').select('thaana').get(),
    db.collection('wordbank').get(),
  ])
  for (const d of [...words.docs, ...forms.docs]) {
    const t = String(d.get('thaana') ?? '').normalize('NFC').trim()
    if (t) known.words.add(t)
  }
  let inBank = 0
  for (const d of bank.docs) {
    const map = (d.get('words') ?? {}) as Record<string, string>
    for (const w of Object.keys(map)) known.words.add(w)
    inBank += Object.keys(map).length
    const jobId = String(d.get('jobId') ?? '')
    const n = Number(d.get('n') ?? 0)
    if (jobId && n >= (known.openChunk.get(jobId)?.n ?? 0)) known.openChunk.set(jobId, { n, count: Object.keys(map).length })
  }
  console.log(`known: ${known.words.size} words (${words.size} lexicon words, ${forms.size} forms, ${inBank} in the bank in ${bank.size} chunks)`)
  return known
}

// Adds the chunk writes for `words` (word → bank value) to `batch`: the job's open chunk is filled
// first, then new chunks. One write per chunk, whatever the number of words.
export function addChunkWrites(db: Firestore, batch: WriteBatch, known: Known, jobId: string, site: string, words: Map<string, string>) {
  for (const plan of planChunks(jobId, known.openChunk.get(jobId) ?? null, [...words.keys()])) {
    const map = Object.fromEntries(plan.words.map((w) => [w, words.get(w) as string]))
    const chunk = db.collection('wordbank').doc(plan.id)
    if (plan.fresh) batch.create(chunk, { jobId, n: plan.n, site, count: plan.words.length, words: map, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() })
    else batch.set(chunk, { count: FieldValue.increment(plan.words.length), words: map, updatedAt: FieldValue.serverTimestamp() }, { merge: true })
    known.openChunk.set(jobId, { n: plan.n, count: (plan.fresh ? 0 : (known.openChunk.get(jobId)?.count ?? 0)) + plan.words.length })
  }
}
