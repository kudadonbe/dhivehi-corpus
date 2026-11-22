// Writes the public read API's files from the corpus: public/api/lexicon-1.json,
// spellings-1.txt and index.json (docs/API.md section 7). Vite copies public/ into the site, so
// they go live with the next `pnpm deploy`. Commit them: the repo keeps each release of the data.
//
//   pnpm publish-lexicon [--key secrets/corpus-service-account.json]
//
// What is public and what is left out is decided in src/core/publicLexicon.ts (tested).
import { mkdirSync, writeFileSync } from 'node:fs'
import { apiIndex, buildPublicLexicon, spellingList } from '../src/core/publicLexicon.ts'
import { DEFAULT_KEY, openCorpus } from './bank-store.ts'

const args = process.argv.slice(2)
let keyPath = DEFAULT_KEY
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--key') keyPath = args[++i] ?? ''
  else {
    console.error('usage: pnpm publish-lexicon [--key secrets/corpus-service-account.json]')
    process.exit(2)
  }
}
const db = openCorpus(keyPath)

const all = async (name: string) => (await db.collection(name).get()).docs.map((d) => ({ id: d.id, ...d.data() }))
const [roots, words, sentences, sources] = await Promise.all(['corpusRoots', 'corpusWords', 'corpusSentences', 'corpusSources'].map(all))
const forms: Record<string, (Record<string, unknown> & { id: string })[]> = {}
for (const d of (await db.collectionGroup('forms').get()).docs) {
  const word = d.ref.parent.parent
  if (!word || word.parent.id !== 'corpusWords') continue
  ;(forms[word.id] ??= []).push({ id: d.id, ...d.data() })
}

const lex = buildPublicLexicon({ roots, words, forms, sentences, sources }, new Date())
mkdirSync('public/api', { recursive: true })
writeFileSync('public/api/lexicon-1.json', JSON.stringify(lex, null, 1) + '\n')
writeFileSync('public/api/spellings-1.txt', spellingList(lex))
writeFileSync('public/api/index.json', JSON.stringify(apiIndex(lex, '/api'), null, 2) + '\n')
console.log(`public/api: ${JSON.stringify(lex.counts)}`)
process.exit(0)
