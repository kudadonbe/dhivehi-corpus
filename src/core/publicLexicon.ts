// The lexicon for everyone: the public read API (docs/API.md section 7). Built from the corpus by
// scripts/publish-lexicon.ts into static files on the site (/api/...), so reading costs the free
// plan nothing and needs no key: apps, researchers and AI agents read the same files.
//
// Public on purpose, private left out: no editor emails (createdBy, updatedBy, verifiedBy), no
// history (it names editors), no source "permission" notes (they may name people). Drafts are
// included with verified: false, so a reader can keep to checked entries.

export const PUBLIC_LEXICON_FORMAT = 'dhivehi-corpus/lexicon-1'
export const LICENCE = 'CC BY-SA 4.0'
export const ATTRIBUTION = 'Dhivehi corpus (kd-dhivehi-corpus.web.app), CC BY-SA 4.0'

type Doc = Record<string, unknown> & { id: string }

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const day = (v: unknown): string => {
  if (typeof v === 'number' && Number.isFinite(v)) return new Date(v).toISOString().slice(0, 10)
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10)
  const o = v as { toMillis?: () => number } | null
  if (o && typeof o.toMillis === 'function') return new Date(o.toMillis()).toISOString().slice(0, 10)
  return ''
}
const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id)
const byThaana = (a: { thaana: string; id: string }, b: { thaana: string; id: string }) => a.thaana.localeCompare(b.thaana) || byId(a, b)

export interface PublicInput {
  roots: Doc[]
  words: Doc[]
  forms: Record<string, Doc[]> // by word id; each form's id is its dialect
  sentences: Doc[]
  sources: Doc[]
}

export function buildPublicLexicon(d: PublicInput, now: Date) {
  const sources = d.sources.map((s) => ({ id: s.id, kind: str(s.kind), title: str(s.title), author: str(s.author), year: str(s.year), details: str(s.details) })).sort(byId)
  const roots = d.roots.map((r) => ({
    id: r.id, thaana: str(r.thaana), latin: str(r.latin), meaningEn: str(r.meaningEn), meaningDv: str(r.meaningDv),
    origin: str(r.origin), notes: str(r.notes), sources: strs(r.sources), verified: r.verified === true, updated: day(r.updatedAt),
  })).sort(byThaana)
  const words = d.words.map((w) => ({
    id: w.id, thaana: str(w.thaana), latin: str(w.latin), rootId: str(w.rootId), pos: str(w.pos),
    meaningEn: str(w.meaningEn), meaningDv: str(w.meaningDv), category: str(w.category),
    scientificName: str(w.scientificName), partUsed: str(w.partUsed), notes: str(w.notes), sources: strs(w.sources),
    verified: w.verified === true, updated: day(w.updatedAt),
    forms: (d.forms[w.id] ?? []).map((f) => ({ dialect: f.id, thaana: str(f.thaana), latin: str(f.latin), pronunciation: str(f.pronunciation), notes: str(f.notes), speaker: str(f.speaker), sources: strs(f.sources) })).sort((a, b) => a.dialect.localeCompare(b.dialect)),
  })).filter((w) => w.thaana || w.latin).sort(byThaana)
  const sentences = d.sentences.map((s) => ({
    id: s.id, thaana: str(s.thaana), translationEn: str(s.translationEn), dialect: str(s.dialect), wordIds: strs(s.wordIds), sources: strs(s.sources), notes: str(s.notes),
  })).sort(byId)
  return {
    format: PUBLIC_LEXICON_FORMAT,
    licence: LICENCE,
    attribution: ATTRIBUTION,
    generatedAt: now.toISOString(),
    counts: { roots: roots.length, words: words.length, verifiedWords: words.filter((w) => w.verified).length, forms: words.reduce((n, w) => n + w.forms.length, 0), sentences: sentences.length, sources: sources.length },
    sources, roots, words, sentences,
  }
}
export type PublicLexicon = ReturnType<typeof buildPublicLexicon>

// Every spelling the lexicon knows, words and dialect forms, one per line, sorted: for spell
// checkers and quick lookups.
export function spellingList(lex: PublicLexicon): string {
  const set = new Set<string>()
  for (const w of lex.words) {
    if (w.thaana) set.add(w.thaana.normalize('NFC').trim())
    for (const f of w.forms) if (f.thaana) set.add(f.thaana.normalize('NFC').trim())
  }
  return [...set].filter(Boolean).sort((a, b) => a.localeCompare(b)).join('\n') + (set.size ? '\n' : '')
}

// What /api/index.json says: the files, their formats and counts, for programs and agents.
export function apiIndex(lex: PublicLexicon, base: string) {
  return {
    name: 'Dhivehi corpus: public API',
    licence: LICENCE,
    attribution: ATTRIBUTION,
    docs: 'https://github.com/kudadonbe/dhivehi-corpus/blob/main/docs/API.md',
    generatedAt: lex.generatedAt,
    files: [
      { path: `${base}/lexicon-1.json`, format: PUBLIC_LEXICON_FORMAT, what: 'The whole lexicon: roots, words with their dialect forms, sentences, sources', counts: lex.counts },
      { path: `${base}/spellings-1.txt`, format: 'text/plain, one spelling a line', what: 'Every spelling the lexicon knows (words and dialect forms)' },
    ],
    corrections: {
      what: "An app's corrected Dhivehi labels, live",
      url: 'https://firestore.googleapis.com/v1/projects/kd-dhivehi-corpus/databases/(default)/documents/published/{app}',
    },
  }
}
