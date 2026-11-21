import { describe, expect, it } from 'vitest'
import { SAMPLE_ROOT, SAMPLE_SENTENCE, SAMPLE_WORDS, TERMS, wordText } from './grammar'

describe('grammar sample', () => {
  it('every word starts with the root', () => {
    for (const w of SAMPLE_WORDS) {
      expect(w.segments[0]).toEqual({ text: SAMPLE_ROOT.thaana, kind: 'root' })
      expect(wordText(w.segments).normalize('NFC')).toBe(wordText(w.segments))
    }
  })

  it('the sentence is one tree with one head', () => {
    const toks = SAMPLE_SENTENCE.tokens
    expect(toks.filter((t) => t.head === -1)).toHaveLength(1)
    for (const t of toks) {
      if (t.head === -1) expect(t.role).toBeNull()
      else {
        expect(t.head).toBeGreaterThanOrEqual(0)
        expect(t.head).toBeLessThan(toks.length)
        expect(t.role).not.toBeNull()
      }
    }
  })

  it('every term used has a name', () => {
    const used = [...SAMPLE_WORDS.flatMap((w) => w.terms), ...SAMPLE_SENTENCE.tokens.flatMap((t) => [...t.terms, ...(t.role ? [t.role] : [])])]
    for (const id of used) expect(TERMS[id].en).not.toBe('')
  })
})
