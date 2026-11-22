// Words from a text on this PC into the word bank: a book, a translation, documents. Only NEW,
// unique words are kept (a word the lexicon or the bank has is skipped); the text itself, its
// sentences and its order are not kept anywhere. docs/WORDBANK.md, "Words from a text".
//
//   pnpm bank-text <file.txt> --source <name> [--dry-run] [--key secrets/corpus-service-account.json]
//
// --source names where the words came from (shown on the review screen and in each lexicon entry
// made from them), e.g. "tanzil.net/dv.divehi". The run is recorded as a finished job in
// crawlJobs, so it shows in the Word bank tab like a crawl. Lines starting with # are skipped.
import { readFileSync } from 'node:fs'
import { FieldValue } from 'firebase-admin/firestore'
import { bankValue, checkWord, extractWords } from '../src/core/words.ts'
import { addChunkWrites, DEFAULT_KEY, loadKnown, openCorpus } from './bank-store.ts'

const usage = 'usage: pnpm bank-text <file.txt> --source <name> [--dry-run] [--key secrets/corpus-service-account.json]'
const args = process.argv.slice(2)
let file = ''
let source = ''
let dryRun = false
let keyPath = DEFAULT_KEY
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--source') source = (args[++i] ?? '').trim()
  else if (args[i] === '--key') keyPath = args[++i] ?? ''
  else if (args[i] === '--dry-run') dryRun = true
  else if (!file && !args[i].startsWith('--')) file = args[i]
  else {
    console.error(usage)
    process.exit(2)
  }
}
if (!file || !source) {
  console.error(usage)
  process.exit(2)
}

const lines = readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'))
const db = openCorpus(keyPath)
const known = await loadKnown(db)

const today = new Date().toISOString().slice(0, 10)
const fresh = new Map<string, string>() // word → bank value, in the order first met
let seen = 0
let endings = 0
// An Arabic word in Arabic letters takes its Dhivehi ending as the next, Thaana word ("عالم ތަކުގެ"):
// that ending is not a word of its own.
const ARABIC = /[؀-ۿݐ-ݿﭐ-ﷱﷳ-﷿ﹰ-﻿]/
for (const line of lines) {
  let afterArabic = false
  for (const token of line.split(/\s+/)) {
    const skip = afterArabic && /^[ހ-޿]/.test(token)
    afterArabic = ARABIC.test(token) && !/[ހ-޿]$/.test(token)
    for (const raw of extractWords(token)) {
      const w = raw.normalize('NFC')
      if (!w) continue
      seen++
      if (skip) { endings++; continue }
      if (known.words.has(w) || fresh.has(w)) continue
      fresh.set(w, bankValue(today, checkWord(w)))
    }
  }
}
console.log(`${endings} endings after Arabic words left out`)
const flagged = [...fresh.values()].filter((v) => v.split('|')[1]).length
console.log(`${lines.length} lines, ${seen} words read, ${fresh.size} new (${flagged} with spelling issues)`)

if (dryRun) {
  console.log('dry run: nothing saved. A sample of the new words:')
  console.log([...fresh.keys()].slice(0, 40).join(' '))
  process.exit(0)
}
if (fresh.size === 0) process.exit(0)

// One job, its chunks and its summary in one batch: a handful of writes for thousands of words.
const job = db.collection('crawlJobs').doc()
const batch = db.batch()
addChunkWrites(db, batch, known, job.id, source, fresh)
batch.create(job, {
  url: source, site: source, kind: 'text', maxPages: 0, status: 'done', stopRequested: false,
  requestedBy: 'bank-text', pagesRead: lines.length, newWords: fresh.size,
  requestedAt: FieldValue.serverTimestamp(), startedAt: FieldValue.serverTimestamp(), finishedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
})
await batch.commit()
console.log(`saved ${fresh.size} new words as job ${job.id}`)
process.exit(0)
