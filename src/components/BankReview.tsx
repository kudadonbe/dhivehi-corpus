import { useEffect, useMemo, useState } from 'react'
import { collection, onSnapshot } from 'firebase/firestore'
import { db } from '../firebase'
import { reviewBank, useAllForms, useWords, type BankDecision } from '../lexicon'
import { bankValue, checkWord, pushSpelling, reviewFilter, reviewQueue, type BankChunk, type ReviewFilter, type ReviewItem } from '../core/words'
import { useT } from '../ui/i18n'
import type { UiKey } from '../ui/text'

// Reviewing the word bank: each word found by a crawl goes to the lexicon (ބަސްފޮތް) as a draft,
// is fixed (misspelled: its right spelling goes to the lexicon), or is marked not a word. A reviewed
// word stays in the bank, so a crawl never collects it again. src/lexicon.ts reviewBank writes it.

const FILTERS: ReviewFilter[] = ['todo', 'flagged', 'added', 'fixed', 'rejected']
const PAGE = 40

export function BankReview() {
  const t = useT()
  const words = useWords()
  const forms = useAllForms()
  const [chunks, setChunks] = useState<BankChunk[]>([])
  const [filter, setFilter] = useState<ReviewFilter>('todo')
  const [q, setQ] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [fixing, setFixing] = useState<{ word: string; text: string } | null>(null)
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  // The bank: one read per chunk of up to 4,000 words, again only for a chunk that changes.
  useEffect(() => onSnapshot(collection(db, 'wordbank'), (s) =>
    setChunks(s.docs.map((d) => ({ id: d.id, site: String(d.get('site') ?? ''), words: (d.get('words') ?? {}) as Record<string, string> }))), () => setChunks([])), [])

  const lexicon = useMemo(() => {
    const set = new Set<string>()
    for (const w of words) if (w.thaana) set.add(w.thaana.normalize('NFC').trim())
    for (const list of forms.values()) for (const f of list) if (f.thaana) set.add(f.thaana.normalize('NFC').trim())
    return set
  }, [words, forms])
  const queue = useMemo(() => reviewQueue(chunks, lexicon), [chunks, lexicon])
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f, queue.filter((x) => reviewFilter(x, f)).length])) as Record<ReviewFilter, number>, [queue])
  const needle = q.trim().normalize('NFC')
  const list = useMemo(() => queue.filter((x) => reviewFilter(x, filter) && (!needle || x.word.includes(needle) || x.variants.some((v) => v.includes(needle)))), [queue, filter, needle])
  const visible = list.slice(0, shown)
  const pickedItems = list.filter((x) => picked.has(x.word))

  const run = async (items: ReviewItem[], decide: (x: ReviewItem) => { value: string; push: string | null } | null) => {
    setErr('')
    setMsg('')
    const ds: BankDecision[] = []
    const pushing = new Set<string>() // one lexicon entry per spelling, even within one go
    let held = 0
    for (const x of items) {
      const d = decide(x)
      if (!d) { held++; continue }
      const push = d.push && !pushing.has(d.push) ? d.push : null
      if (push) pushing.add(push)
      ds.push({ chunkId: x.chunkId, word: x.word, value: d.value, push, note: `Word bank: ${x.site}, ${x.firstSeen}` })
    }
    if (!ds.length) { if (held) setErr(t('review.notThaana', { n: held })); return }
    setBusy({ done: 0, total: ds.length })
    try {
      await reviewBank(ds, (done, total) => setBusy({ done, total }))
      setMsg(t('review.done', { n: ds.length, pushed: ds.filter((d) => d.push).length }))
      if (held) setErr(t('review.notThaana', { n: held }))
      setPicked(new Set())
      setFixing(null)
    } catch {
      setErr(t('common.notSavedRetry'))
    } finally {
      setBusy(null)
    }
  }

  // Push to the lexicon as it is written.
  const add = (items: ReviewItem[]) => run(items, (x) => {
    const target = pushSpelling(x.word, '', lexicon)
    if (target === 'not_thaana') return null
    return { value: bankValue(x.firstSeen, x.issues, 'added'), push: target }
  })
  // Misspelled: the right spelling goes to the lexicon (if new); the bank keeps both.
  const fix = (x: ReviewItem, spelling: string) => run([x], () => {
    const target = pushSpelling(x.word, spelling, lexicon)
    if (target === 'not_thaana') return null
    return { value: bankValue(x.firstSeen, x.issues, 'fixed', spelling.normalize('NFC').trim()), push: target }
  })
  const reject = (items: ReviewItem[]) => run(items, (x) => ({ value: bankValue(x.firstSeen, x.issues, 'rejected'), push: null }))
  const undo = (x: ReviewItem) => run([x], () => ({ value: bankValue(x.firstSeen, x.issues), push: null }))

  const toggle = (w: string) => setPicked((p) => { const n = new Set(p); if (n.has(w)) n.delete(w); else n.add(w); return n })
  const fixOk = (s: string) => { const v = s.normalize('NFC').trim(); return /[ހ-޿]/.test(v) && !/\s/.test(v) && !checkWord(v).includes('arabic_mixed') }

  return (
    <section className="review">
      <p className="hint">{t('review.hint')}</p>
      <div className="chips" role="tablist">
        {FILTERS.map((f) => (
          <button key={f} type="button" role="tab" className="chip" aria-selected={filter === f} onClick={() => { setFilter(f); setShown(PAGE); setPicked(new Set()) }}>
            {t(`review.filter.${f}` as UiKey)} <span className="count">{counts[f]}</span>
          </button>
        ))}
      </div>
      <div className="toolbar">
        <label className="field grow"><span>{t('common.search')}</span><input id="review-q" dir="rtl" lang="dv" value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE) }} /></label>
      </div>
      {filter === 'todo' || filter === 'flagged' ? (
        <div className="actions review-bulk">
          <button type="button" onClick={() => setPicked(new Set(visible.map((x) => x.word)))}>{t('review.pickShown', { n: visible.length })}</button>
          <button type="button" className="primary" disabled={!pickedItems.length || !!busy} onClick={() => void add(pickedItems)}>{t('review.addPicked', { n: pickedItems.length })}</button>
          <button type="button" disabled={!pickedItems.length || !!busy} onClick={() => void reject(pickedItems)}>{t('review.rejectPicked', { n: pickedItems.length })}</button>
        </div>
      ) : null}
      {busy && <p className="status" role="status">{t('import.saving', busy)}</p>}
      {msg && <p className="status" role="status">{msg}</p>}
      {err && <p className="problem" role="alert">{err}</p>}

      {visible.length === 0 ? <p className="empty">{t(chunks.length ? 'common.nothingMatches' : 'bank.noWords')}</p> : (
        <ul className="rows">
          {visible.map((x) => (
            <li key={x.word} className={'row review-row ' + (x.state === 'added' ? 'st-fixed' : x.state ? 'st-checked' : '')}>
              <div className="review-head">
                {!x.state && <input type="checkbox" aria-label={t('review.pick')} checked={picked.has(x.word)} onChange={() => toggle(x.word)} />}
                <span className="dv-word">{x.word}</span>
                {x.issues.map((i) => <span key={i} className="pill new">{t(`issue.${i}` as UiKey)}</span>)}
                {x.inLexicon && <span className="pill fixed">{t('review.inLexicon')}</span>}
                {x.state === 'fixed' && <span className="pill fixed">→ <span className="dv-word">{x.fix}</span></span>}
                {x.state && <span className="pill">{t(`review.filter.${x.state}` as UiKey)}</span>}
              </div>
              {x.variants.length > 0 && <p className="hint">{t('review.variants')} <span className="dv-word variants">{x.variants.join('، ')}</span></p>}
              <p className="meta"><bdi dir="ltr">{x.site}</bdi> · <bdi dir="ltr">{x.firstSeen}</bdi></p>
              {fixing?.word === x.word ? (
                <form className="actions" onSubmit={(e) => { e.preventDefault(); if (fixOk(fixing.text)) void fix(x, fixing.text) }}>
                  <input dir="rtl" lang="dv" className="review-fix" aria-label={t('review.rightSpelling')} placeholder={t('review.rightSpelling')} value={fixing.text} aria-invalid={fixing.text !== '' && !fixOk(fixing.text)} onChange={(e) => setFixing({ word: x.word, text: e.target.value })} autoFocus />
                  <button type="submit" className="primary" disabled={!fixOk(fixing.text) || !!busy}>{t('review.saveFix')}</button>
                  <button type="button" className="quiet" onClick={() => setFixing(null)}>{t('common.cancel')}</button>
                </form>
              ) : !x.state ? (
                <div className="actions">
                  <button type="button" className="primary" disabled={!!busy} onClick={() => void add([x])}>{t(x.inLexicon ? 'review.markAdded' : 'review.add')}</button>
                  <button type="button" disabled={!!busy} onClick={() => setFixing({ word: x.word, text: x.word })}>{t('review.fix')}</button>
                  <button type="button" className="quiet" disabled={!!busy} onClick={() => void reject([x])}>{t('review.reject')}</button>
                </div>
              ) : x.state === 'rejected' ? (
                <div className="actions"><button type="button" className="quiet" disabled={!!busy} onClick={() => void undo(x)}>{t('review.undo')}</button></div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {list.length > shown && <button type="button" className="more" onClick={() => setShown((n) => n + PAGE)}>{t('review.more', { n: list.length - shown })}</button>}
    </section>
  )
}
