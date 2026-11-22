import { describe, expect, it } from 'vitest'
import { apiIndex, buildPublicLexicon, PUBLIC_LEXICON_FORMAT, spellingList } from './publicLexicon'

const now = new Date('2026-11-22T10:00:00Z')
const input = {
  roots: [{ id: 'r1', thaana: 'ލިޔ', latin: 'liy', meaningEn: 'write', createdBy: 'a@x.mv', updatedBy: 'a@x.mv', verifiedBy: 'b@x.mv', verified: true, updatedAt: 1_795_000_000_000 }],
  words: [
    { id: 'w2', thaana: 'ބަސް', latin: 'bas', rootId: '', verified: false, createdBy: 'a@x.mv', updatedBy: 'a@x.mv', verifiedBy: '' },
    { id: 'w1', thaana: 'ލިޔުން', latin: 'liyun', rootId: 'r1', verified: true, verifiedBy: 'b@x.mv', updatedAt: '2026-11-20T08:00:00Z' },
    { id: 'w3', thaana: '', latin: '' },
  ],
  forms: { w1: [{ id: 'addu', thaana: 'ލިޔުން', speaker: 'elder, Hithadhoo', updatedBy: 'c@x.mv' }, { id: 'huvadhu', thaana: 'ލިޔުމް' }] },
  sentences: [{ id: 's1', thaana: 'ކުދިން ލިޔަނީ', wordIds: ['w1'], createdBy: 'a@x.mv' }],
  sources: [{ id: 'src1', kind: 'person', title: 'Interview', permission: 'Given by Aminath on 2026-01-01', createdBy: 'a@x.mv' }],
}

describe('public lexicon', () => {
  const lex = buildPublicLexicon(input, now)
  const text = JSON.stringify(lex)

  it('carries no editor emails, history or permission notes', () => {
    expect(text).not.toMatch(/@x\.mv/)
    expect(text).not.toMatch(/Aminath/)
    expect(text).not.toMatch(/createdBy|updatedBy|verifiedBy|history|permission/)
  })

  it('keeps the content, drafts marked', () => {
    expect(lex.format).toBe(PUBLIC_LEXICON_FORMAT)
    expect(lex.words.map((w) => w.id)).toEqual(['w2', 'w1']) // by Thaana; the empty word dropped
    expect(lex.words.find((w) => w.id === 'w2')?.verified).toBe(false)
    const w1 = lex.words.find((w) => w.id === 'w1')
    expect(w1?.forms.map((f) => f.dialect)).toEqual(['addu', 'huvadhu'])
    expect(w1?.forms[0].speaker).toBe('elder, Hithadhoo')
    expect(w1?.updated).toBe('2026-11-20')
    expect(lex.roots[0].updated).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(lex.counts).toEqual({ roots: 1, words: 2, verifiedWords: 1, forms: 2, sentences: 1, sources: 1 })
  })

  it('lists every spelling once', () => {
    expect(spellingList(lex).split('\n').filter(Boolean).sort()).toEqual(['ބަސް', 'ލިޔުމް', 'ލިޔުން'].sort())
  })

  it('indexes the files', () => {
    const idx = apiIndex(lex, '/api')
    expect(idx.files.map((f) => f.path)).toEqual(['/api/lexicon-1.json', '/api/spellings-1.txt'])
  })
})
