import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  bankValue, checkWord, emptyBank, pushSpelling, reviewFilter, reviewQueue, extractWords, fold, MAX_WORD, mergePage, parseBank, parseBankValue, parseKnown, planChunks, sortBank, splitAkuru, splitSyllables, summarise, urlHash,
  type BankChunk, type PageWords,
} from './words'

// Broken spellings built from code points, so the fault is plain to see.
const KAAFU = '\u0786' // ކ
const TAVIYANI = '\u0793' // ޓ
const ABAFILI = '\u07A6' // ަ
const OOBOOFILI = '\u07AF' // ޯ
const UBUFILI = '\u07AA' // ު
const SUKUN = '\u07B0' // ް

const OWNER = 'ބޮޑު ބާޒާރުގައި ހުންނަ މޮޅު ތަކެތީގައި ސިލްޖަހަންޏާ ޕޯސްޓް އޮފީހުގެ ވެރިޔަކު ވާނީ ދާށެވެ'

describe('extractWords', () => {
  it('reads the Thaana words of a text in order, repeats kept', () => {
    expect(extractWords('ދިވެހި ކޯޓު، ޤާނޫނު؛ އަދާލަތު؟ ދިވެހި')).toEqual(['ދިވެހި', 'ކޯޓު', 'ޤާނޫނު', 'އަދާލަތު', 'ދިވެހި'])
  })
  it('reads the owner’s sentence as 11 words', () => {
    expect(extractWords(OWNER)).toHaveLength(11)
    expect(extractWords(OWNER)[5]).toBe('ސިލްޖަހަންޏާ')
  })
  it('ignores Latin, digits and Arabic alone; Latin and digits split words', () => {
    expect(extractWords('Court ކޯޓު 2026 ١٢٣ abc')).toEqual(['ކޯޓު'])
    expect(extractWords('ކޯޓު123ދިވެހި')).toEqual(['ކޯޓު', 'ދިވެހި'])
    expect(extractWords('بسم الله')).toEqual([])
  })
  it('removes joiners and tatweel inside a word, and strips punctuation', () => {
    expect(extractWords('ދިވެ‌ހި ކޯ‍ޓު ޤާـނޫނު')).toEqual(['ދިވެހި', 'ކޯޓު', 'ޤާނޫނު'])
    expect(extractWords('"ދިވެހި" (ކޯޓު). «އަދާލަތު»!')).toEqual(['ދިވެހި', 'ކޯޓު', 'އަދާލަތު'])
  })
  it('keeps ﷲ and Arabic stuck to a Thaana word, so it can be flagged', () => {
    expect(extractWords('ޢަބްދުﷲ')).toEqual(['ޢަބްދުﷲ'])
    expect(extractWords('ދިވެހިعربي')).toEqual(['ދިވެހިعربي'])
  })
  it('normalises to NFC', () => {
    expect(extractWords('ދިވެހި'.normalize('NFD'))).toEqual(['ދިވެހި'])
  })
})

describe('splitSyllables (the owner’s split_thaana_word)', () => {
  it('closes the previous syllable with a letter and sukun', () => {
    expect(splitSyllables('ސިލްޖަހަންޏާ')).toEqual(['ސިލް', 'ޖަ', 'ހަން', 'ޏާ'])
    expect(splitSyllables('ޕޯސްޓް')).toEqual(['ޕޯސްޓް'])
    expect(splitSyllables('ހުންނަ')).toEqual(['ހުން', 'ނަ'])
  })
  it('splits plain words letter by letter', () => {
    expect(splitSyllables('ދިވެހި')).toEqual(['ދި', 'ވެ', 'ހި'])
    expect(splitSyllables('ބާޒާރުގައި')).toEqual(['ބާ', 'ޒާ', 'ރު', 'ގަ', 'އި'])
  })
  it('splits the owner’s sentence', () => {
    expect(extractWords(OWNER).map((w) => splitSyllables(w).join('|'))).toEqual([
      'ބޮ|ޑު', 'ބާ|ޒާ|ރު|ގަ|އި', 'ހުން|ނަ', 'މޮ|ޅު', 'ތަ|ކެ|ތީ|ގަ|އި', 'ސިލް|ޖަ|ހަން|ޏާ', 'ޕޯސްޓް', 'އޮ|ފީ|ހު|ގެ', 'ވެ|ރި|ޔަ|ކު', 'ވާ|ނީ', 'ދާ|ށެ|ވެ',
    ])
  })
  it('never loses a character, and does not fail on a sukun first in the word', () => {
    expect(splitSyllables(SUKUN + KAAFU + ABAFILI)).toEqual([SUKUN, KAAFU + ABAFILI])
    expect(splitSyllables('ސް')).toEqual(['ސް'])
    for (const w of extractWords(OWNER)) expect(splitSyllables(w).join('')).toBe(w)
  })
})

describe('splitAkuru', () => {
  it('pairs each letter with its fili or sukun', () => {
    expect(splitAkuru('ކޯޓު')).toEqual([{ letter: KAAFU, sign: OOBOOFILI }, { letter: TAVIYANI, sign: UBUFILI }])
    expect(splitAkuru('ޕޯސްޓް').map((a) => a.sign)).toEqual([OOBOOFILI, SUKUN, SUKUN])
  })
  it('shows a bare letter and a sign with no letter', () => {
    expect(splitAkuru(KAAFU)).toEqual([{ letter: KAAFU, sign: null }])
    expect(splitAkuru(KAAFU + ABAFILI + ABAFILI)).toEqual([{ letter: KAAFU, sign: ABAFILI }, { letter: null, sign: ABAFILI }])
    expect(splitAkuru(ABAFILI + KAAFU + ABAFILI)).toEqual([{ letter: null, sign: ABAFILI }, { letter: KAAFU, sign: ABAFILI }])
  })
})

describe('checkWord', () => {
  it('finds nothing wrong with good words', () => {
    for (const w of ['ދިވެހި', 'ކޯޓު', 'ޤާނޫނު', 'އަދާލަތު', 'ޢަބްދުﷲ', ...extractWords(OWNER)]) expect(checkWord(w), w).toEqual([])
  })
  it('flags a word ending in a bare letter', () => {
    expect(checkWord('ކޯޓ')).toEqual(['ends_bare'])
    expect(checkWord(KAAFU)).toEqual(['ends_bare'])
  })
  it('flags a bare letter inside a word', () => {
    expect(checkWord('ކޓު')).toEqual(['bare_letter'])
    expect(checkWord('ހިނކި')).toEqual(['bare_letter'])
  })
  it('accepts a bare noonu before ބ ދ ޑ ގ (prenasalised stops)', () => {
    for (const w of ['ހިނގި', 'އުޅަނދު', 'ފަނޑިޔާރު', 'ލަނޑުދަނޑިތަކެއް', 'މާބަނޑުވުން', 'ހަނބަ']) expect(checkWord(w), w).toEqual([])
    expect(checkWord('ހިނ')).toEqual(['ends_bare'])
  })
  it('flags two vowel signs on one letter', () => {
    expect(checkWord('ކުރިއަަށްގެންދާ')).toEqual(['double_sign'])
    expect(checkWord(KAAFU + ABAFILI + ABAFILI)).toEqual(['double_sign'])
    expect(checkWord(KAAFU + ABAFILI + SUKUN)).toEqual(['double_sign'])
  })
  it('flags a fili or sukun with no letter before it', () => {
    expect(checkWord(ABAFILI + 'ކޯޓު')).toEqual(['orphan_sign'])
    expect(checkWord(SUKUN + KAAFU + ABAFILI)).toEqual(['orphan_sign'])
  })
  it('flags Arabic letters mixed in, but not ﷲ', () => {
    expect(checkWord('ދިވެހިعربي')).toEqual(['arabic_mixed'])
    expect(checkWord('ﷲ' + 'ގެ')).toEqual([])
  })
  it('flags a very long word', () => {
    expect(checkWord('ދި'.repeat(MAX_WORD / 2))).toEqual([])
    expect(checkWord('ދި'.repeat(MAX_WORD / 2 + 1))).toEqual(['too_long'])
  })
  it('gives several codes in a fixed order', () => {
    expect(checkWord(ABAFILI + 'ކޓ')).toEqual(['orphan_sign', 'bare_letter', 'ends_bare'])
  })
})

describe('fold', () => {
  it('folds dotted Arabic-derived letters onto plain ones and keeps the fili', () => {
    expect(fold('ޤާނޫނު')).toBe('ގާނޫނު')
    expect(fold('ތަޢުލީމު')).toBe('ތައުލީމު')
    expect(fold('ޙައްޤު')).toBe('ހައްގު')
    expect(fold('ޝަރީޢަތް')).toBe('ސަރީއަތް')
    expect(fold('ޘ ޚ ޛ ޜ ޝ ޞ ޟ ޠ ޡ ޢ ޣ ޤ ޥ ށ ޒ ޙ')).toBe('ސ ހ ސ ސ ސ ސ ސ ތ ސ އ ގ ގ ވ ސ ސ ހ')
  })
  it('leaves plain words alone', () => {
    expect(fold('ދިވެހި')).toBe('ދިވެހި')
    expect(fold('އަދާލަތު')).toBe('އަދާލަތު')
  })
})

describe('the bank', () => {
  const page = (urlHash: string, words: string[], host = 'example.mv', date = '2026-11-18'): PageWords => ({ urlHash, host, date, words })

  it('hashes a URL with SHA-256', async () => {
    const url = 'https://example.mv/news/1'
    expect(await urlHash(url)).toBe(createHash('sha256').update(url, 'utf8').digest('hex'))
  })

  it('keeps each new word once, with the site and date it was first read on', () => {
    const b = mergePage(emptyBank(), page('h1', ['ދިވެހި', 'ކޯޓު', 'ދިވެހި', 'ކޯޓ']))
    expect(b.pages).toEqual({ h1: '2026-11-18' })
    expect(Object.keys(b.words)).toEqual(['ދިވެހި', 'ކޯޓު', 'ކޯޓ'])
    expect(b.words['ދިވެހި']).toEqual({ site: 'example.mv', firstSeen: '2026-11-18', issues: [], fold: 'ދިވެހި' })
    expect(b.words['ކޯޓ'].issues).toEqual(['ends_bare'])
  })

  it('never collects a word again, from the same site or another', () => {
    const b = mergePage(emptyBank(), page('h1', ['ދިވެހި']))
    const c = mergePage(b, page('h2', ['ޤާނޫނު', 'ދިވެހި'], 'news.mv', '2026-11-20'))
    expect(c.words['ދިވެހި']).toBe(b.words['ދިވެހި'])
    expect(c.words['ޤާނޫނު']).toEqual({ site: 'news.mv', firstSeen: '2026-11-20', issues: [], fold: 'ގާނޫނު' })
    expect(Object.keys(c.words)).toHaveLength(2)
  })

  it('passes over the known words (the lexicon’s, say)', () => {
    const known = parseKnown('ދިވެހި\nކޯޓު\n')
    const b = mergePage(emptyBank(), page('h1', ['ދިވެހި', 'ކޯޓު', 'ޤާނޫނު']), known)
    expect(Object.keys(b.words)).toEqual(['ޤާނޫނު'])
    expect(b.pages).toEqual({ h1: '2026-11-18' })
  })

  it('reads known words from a word bank, a JSON array or lines', () => {
    const bank = mergePage(emptyBank(), page('h1', ['ދިވެހި']))
    expect([...parseKnown(JSON.stringify(bank))]).toEqual(['ދިވެހި'])
    expect([...parseKnown('["ކޯޓު", 3, "ދިވެހި"]')]).toEqual(['ކޯޓު', 'ދިވެހި'])
    const lexicon = { format: 'dhivehi-corpus', version: 1, words: [{ thaana: 'ބަސް', forms: [{ thaana: 'ބަހު' }] }, { thaana: '', latin: 'draft' }] }
    expect([...parseKnown(JSON.stringify(lexicon))]).toEqual(['ބަސް', 'ބަހު'])
    expect([...parseKnown('ކޯޓު\r\n\r\n ދިވެހި \n')]).toEqual(['ކޯޓު', 'ދިވެހި'])
  })

  it('never reads a page twice', () => {
    const b = mergePage(emptyBank(), page('h1', ['ދިވެހި']))
    const again = mergePage(b, page('h1', ['ދިވެހި', 'ކޯޓު'], 'example.mv', '2026-12-01'))
    expect(again).toBe(b)
  })

  it('does not change the bank it is given', () => {
    const a = emptyBank()
    const b = mergePage(a, page('h1', ['ދިވެހި']))
    mergePage(b, page('h2', ['ކޯޓު']))
    expect(a).toEqual(emptyBank())
    expect(Object.keys(b.words)).toEqual(['ދިވެހި'])
  })

  it('sorts words in code-point order for stable files', () => {
    const x = sortBank(mergePage(emptyBank(), page('h1', ['ކޯޓު', 'ދިވެހި', 'އަދާލަތު'])))
    expect(Object.keys(x.words)).toEqual([...Object.keys(x.words)].sort())
  })

  it('takes in a wordbank-1 file, dropping the counts', () => {
    const v1 = { format: 'dhivehi-corpus/wordbank-1', version: 1, pages: { h1: '2026-11-18' }, words: { 'ދިވެހި': { count: 9, pages: 3, sites: ['a.mv', 'b.mv'], firstSeen: '2026-11-17', lastSeen: '2026-11-19', issues: [], fold: 'ދިވެހި' } } }
    expect(parseBank(JSON.stringify(v1))).toEqual({ format: 'dhivehi-corpus/wordbank-2', version: 2, pages: { h1: '2026-11-18' }, words: { 'ދިވެހި': { site: 'a.mv', firstSeen: '2026-11-17', issues: [], fold: 'ދިވެހި' } } })
  })

  it('summarises and round-trips through JSON', () => {
    const b = mergePage(emptyBank(), page('h1', ['ދިވެހި', 'ދިވެހި', 'ކޯޓ', 'ޤާނޫނު', 'ގާނޫނު']))
    expect(summarise(b)).toEqual({
      format: 'dhivehi-corpus/wordbank-2', pages: 1, uniqueWords: 4, withIssues: 1, folds: 3,
      issues: { orphan_sign: 0, double_sign: 0, bare_letter: 0, ends_bare: 1, arabic_mixed: 0, too_long: 0 },
    })
    expect(parseBank(JSON.stringify(b))).toEqual(b)
    expect(() => parseBank('{"format":"other"}')).toThrow()
  })
})

describe('the bank in Firestore chunks', () => {
  it('stores a word as its date and issues, and reads it back', () => {
    expect(bankValue('2026-11-20', ['ends_bare', 'too_long'])).toBe('2026-11-20|ends_bare,too_long')
    expect(parseBankValue('2026-11-20|ends_bare,too_long')).toEqual({ firstSeen: '2026-11-20', issues: ['ends_bare', 'too_long'], state: '', fix: '' })
    expect(parseBankValue('2026-11-20|')).toEqual({ firstSeen: '2026-11-20', issues: [], state: '', fix: '' })
  })
  it('fills the open chunk first, then starts new ones of at most max words', () => {
    const words = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    expect(planChunks('J', { n: 2, count: 3 }, words, 5)).toEqual([
      { id: 'J-002', n: 2, fresh: false, words: ['a', 'b'] },
      { id: 'J-003', n: 3, fresh: true, words: ['c', 'd', 'e', 'f', 'g'] },
    ])
  })
  it('starts at chunk 1 for a new job, and skips a full open chunk', () => {
    expect(planChunks('J', null, ['a'], 5)).toEqual([{ id: 'J-001', n: 1, fresh: true, words: ['a'] }])
    expect(planChunks('J', { n: 1, count: 5 }, ['a'], 5)).toEqual([{ id: 'J-002', n: 2, fresh: true, words: ['a'] }])
    expect(planChunks('J', { n: 1, count: 2 }, [], 5)).toEqual([])
  })
})

describe('reviewing the bank', () => {
  const chunks: BankChunk[] = [
    { id: 'J-001', site: 'a.mv', words: { 'ޤާނޫނު': '2026-11-20|', 'ކޯޓ': '2026-11-20|ends_bare', 'ދިވެހި': '2026-11-20||added' } },
    { id: 'J-002', site: 'a.mv', words: { 'ގާނޫނު': '2026-11-20|', 'ބަސް': '2026-11-20||fixed|ބަސް' } },
  ]
  const lexicon = new Set(['ދިވެހި'])
  it('keeps the review state in the entry', () => {
    expect(bankValue('2026-11-20', [], 'fixed', 'ބަސް')).toBe('2026-11-20||fixed|ބަސް')
    expect(parseBankValue('2026-11-20|ends_bare|rejected')).toEqual({ firstSeen: '2026-11-20', issues: ['ends_bare'], state: 'rejected', fix: '' })
    expect(parseBankValue('2026-11-20|')).toMatchObject({ state: '', fix: '' })
  })
  it('lists flagged words first, then spelling variants, together', () => {
    const q = reviewQueue(chunks, lexicon)
    expect(q.map((x) => x.word)).toEqual(['ކޯޓ', 'ގާނޫނު', 'ޤާނޫނު', 'ބަސް', 'ދިވެހި'])
    expect(q.find((x) => x.word === 'ޤާނޫނު')!.variants).toEqual(['ގާނޫނު'])
    expect(q.find((x) => x.word === 'ދިވެހި')!.inLexicon).toBe(true)
  })
  it('filters by state', () => {
    const q = reviewQueue(chunks, lexicon)
    expect(q.filter((x) => reviewFilter(x, 'todo')).map((x) => x.word)).toEqual(['ކޯޓ', 'ގާނޫނު', 'ޤާނޫނު'])
    expect(q.filter((x) => reviewFilter(x, 'flagged')).map((x) => x.word)).toEqual(['ކޯޓ'])
    expect(q.filter((x) => reviewFilter(x, 'added')).map((x) => x.word)).toEqual(['ދިވެހި'])
  })
  it('pushes the fix if there is one, nothing if the lexicon has it, never Arabic letters', () => {
    expect(pushSpelling('ޤާނޫނު', '', lexicon)).toBe('ޤާނޫނު')
    expect(pushSpelling('ދިވެހ', 'ދިވެހި', lexicon)).toBeNull()
    expect(pushSpelling('ބަސްع', '', lexicon)).toBe('not_thaana')
  })
})

