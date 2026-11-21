// The Grammar tab's content: one root, the words built on it, and one sentence's structure. A
// placeholder (KD, 2026-11-21): the layout is settled, the analysis is a first draft, and the
// grammar's names (TERMS) are to be filled in from Dhivehi grammar books. Until a term has its
// Dhivehi name, the page shows the English one, marked "to come". Not stored in Firestore yet:
// when the books are in, these become fields of corpusWords and corpusSentences (docs/ROADMAP.md).

export type TermId =
  | 'root' | 'stem' | 'ending' | 'compoundPart'
  | 'noun' | 'verb' | 'participle' | 'compound' | 'agentNoun'
  | 'plural' | 'dative' | 'locative'
  | 'present' | 'focus' | 'imperative' | 'past' | 'perfect' | 'involitive' | 'honorific'
  | 'subject' | 'object' | 'place' | 'predicate'

// dv: the Dhivehi grammar name, '' until it comes from the books. noun, verb and root already
// have the names the lexicon uses (src/ui/text.ts pos.noun, pos.verb, lex.roots).
export const TERMS: Record<TermId, { dv: string; en: string }> = {
  root: { dv: 'މޫބަސް', en: 'root' },
  stem: { dv: '', en: 'stem' },
  ending: { dv: '', en: 'ending' },
  compoundPart: { dv: '', en: 'compound partner' },
  noun: { dv: 'ނަން', en: 'noun' },
  verb: { dv: 'ކަން', en: 'verb' },
  participle: { dv: '', en: 'participle' },
  compound: { dv: '', en: 'compound' },
  agentNoun: { dv: '', en: 'agent noun' },
  plural: { dv: '', en: 'plural' },
  dative: { dv: '', en: 'dative' },
  locative: { dv: '', en: 'locative' },
  present: { dv: '', en: 'present' },
  focus: { dv: '', en: 'focus' },
  imperative: { dv: '', en: 'imperative' },
  past: { dv: '', en: 'past' },
  perfect: { dv: '', en: 'perfect' },
  involitive: { dv: '', en: 'involitive' },
  honorific: { dv: '', en: 'honorific' },
  subject: { dv: '', en: 'subject' },
  object: { dv: '', en: 'object' },
  place: { dv: '', en: 'place' },
  predicate: { dv: '', en: 'predicate' },
}

// A word in parts: the root, endings, and in a compound the second word's root.
export type SegmentKind = 'root' | 'ending' | 'partner'
export interface Segment { text: string; kind: SegmentKind }

export interface SampleWord {
  segments: Segment[]
  latin: string // the parts in Latin, "liy + -un"
  terms: TermId[] // what kind of word: noun, verb + its features
  meaningEn: string
}

export interface SampleToken {
  segments: Segment[]
  glossEn: string
  terms: TermId[]
  role: TermId | null // its part in the sentence; null for the head
  head: number // index of the token it depends on; -1 for the head
}

export interface SampleSentence { tokens: SampleToken[]; translationEn: string }

const seg = (root: string, ...endings: string[]): Segment[] => [{ text: root, kind: 'root' }, ...endings.map((text) => ({ text, kind: 'ending' as const }))]

export const SAMPLE_ROOT = { thaana: 'ލިޔ', latin: 'liy-', meaningDv: 'ލިޔުން', meaningEn: 'write' }

export const SAMPLE_WORDS: SampleWord[] = [
  { segments: seg('ލިޔ', 'ުން'), latin: 'liy + -un', terms: ['noun'], meaningEn: 'writing; a written document' },
  { segments: seg('ލިޔ', 'ުމަށް'), latin: 'liy + -un + -ah', terms: ['noun', 'dative'], meaningEn: 'for writing, to write' },
  { segments: seg('ލިޔ', 'ަނީ'), latin: 'liy + -anee', terms: ['verb', 'present', 'focus'], meaningEn: 'is writing' },
  { segments: seg('ލިޔ', 'ާ'), latin: 'liy + -aa', terms: ['verb', 'imperative'], meaningEn: 'write!' },
  { segments: seg('ލިޔ', 'ުނު'), latin: 'liy + -unu', terms: ['verb', 'past'], meaningEn: 'wrote' },
  { segments: seg('ލިޔ', 'ެއްޖެ'), latin: 'liy + -ejje', terms: ['verb', 'perfect'], meaningEn: 'has written' },
  { segments: seg('ލިޔ', 'ެފައި'), latin: 'liy + -efai', terms: ['participle'], meaningEn: 'having written, written' },
  { segments: seg('ލިޔ', 'ެވުނު'), latin: 'liy + -ev- + -unu', terms: ['verb', 'involitive', 'past'], meaningEn: 'got written (without meaning to)' },
  { segments: seg('ލިޔ', 'ުއްވި'), latin: 'liy + -uvv- + -i', terms: ['verb', 'honorific', 'past'], meaningEn: 'wrote (of someone honoured)' },
  { segments: seg('ލިޔ', 'ުންތެރިޔާ'), latin: 'liy + -un + -theriyaa', terms: ['agentNoun'], meaningEn: 'writer' },
  {
    segments: [{ text: 'ލިޔ', kind: 'root' }, { text: 'ެ', kind: 'ending' }, { text: 'ކިޔ', kind: 'partner' }, { text: 'ުން', kind: 'ending' }],
    latin: 'liy + -e + kiy + -un', terms: ['compound'], meaningEn: 'literature; reading and writing',
  },
]

// "The children are writing letters at school." Dhivehi puts the verb last: the head is the end.
export const SAMPLE_SENTENCE: SampleSentence = {
  translationEn: 'The children are writing letters at school.',
  tokens: [
    { segments: [{ text: 'ކުދިން', kind: 'root' }], glossEn: 'children', terms: ['noun', 'plural'], role: 'subject', head: 3 },
    { segments: [{ text: 'ސްކޫލު', kind: 'root' }, { text: 'ގައި', kind: 'ending' }], glossEn: 'at school', terms: ['noun', 'locative'], role: 'place', head: 3 },
    { segments: [{ text: 'އަކުރު', kind: 'root' }], glossEn: 'letters', terms: ['noun'], role: 'object', head: 3 },
    { segments: seg('ލިޔ', 'ަނީ'), glossEn: 'are writing', terms: ['verb', 'present'], role: null, head: -1 },
  ],
}

export const wordText = (segments: Segment[]) => segments.map((s) => s.text).join('')
