import { useEffect, useState } from 'react'
import { addDoc, collection, doc, getCountFromServer, limit, onSnapshot, orderBy, query, serverTimestamp, updateDoc, type Timestamp } from 'firebase/firestore'
import { db } from '../firebase'
import { crawlAddress } from '../core/crawl'
import type { Issue } from '../core/words'
import { useT } from '../ui/i18n'
import type { UiKey } from '../ui/text'

// The word bank: crawl a whole website for new, unique Thaana words. The crawling is done by the
// worker on the owner's PC (scripts/crawl-worker.ts); this page asks for crawls and shows them.
// docs/WORDBANK.md, "Crawling from the site".

type Status = 'queued' | 'running' | 'stopped' | 'done' | 'failed'
interface Job { id: string; url: string; site: string; status: Status; stopRequested: boolean; pagesRead: number; newWords: number; queued: number; requestedBy: string; error: string }
interface BankWord { word: string; site: string; firstSeen: string; issues: Issue[] }

const ONLINE_MS = 90_000 // the worker beats every 30 s

export function WordBank({ me }: { me: string }) {
  const t = useT()
  const [url, setUrl] = useState('')
  const [maxPages, setMaxPages] = useState('')
  const [err, setErr] = useState('')
  const [jobs, setJobs] = useState<Job[]>([])
  const [words, setWords] = useState<BankWord[]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [lastSeen, setLastSeen] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 15_000)
    const offWorker = onSnapshot(doc(db, 'crawlWorker', 'pc'), (d) => setLastSeen((d.get('lastSeen') as Timestamp | undefined)?.toMillis() ?? null), () => setLastSeen(null))
    const offJobs = onSnapshot(query(collection(db, 'crawlJobs'), orderBy('requestedAt', 'desc'), limit(20)), (s) =>
      setJobs(s.docs.map((d) => {
        const x = d.data()
        return { id: d.id, url: String(x.url ?? ''), site: String(x.site ?? ''), status: x.status as Status, stopRequested: x.stopRequested === true, pagesRead: Number(x.pagesRead ?? 0), newWords: Number(x.newWords ?? 0), queued: Number(x.queued ?? 0), requestedBy: String(x.requestedBy ?? ''), error: String(x.error ?? '') }
      })), () => setJobs([]))
    const offWords = onSnapshot(query(collection(db, 'wordbank'), orderBy('at', 'desc'), limit(60)), (s) =>
      setWords(s.docs.map((d) => ({ word: d.id, site: String(d.get('site') ?? ''), firstSeen: String(d.get('firstSeen') ?? ''), issues: (d.get('issues') ?? []) as Issue[] }))), () => setWords([]))
    return () => { clearInterval(tick); offWorker(); offJobs(); offWords() }
  }, [])

  // The bank's size, again whenever a crawl reports progress.
  const progress = jobs.reduce((n, j) => n + j.newWords, 0)
  useEffect(() => {
    getCountFromServer(collection(db, 'wordbank')).then((c) => setTotal(c.data().count), () => setTotal(null))
  }, [progress])

  const online = lastSeen !== null && now - lastSeen < ONLINE_MS
  const address = crawlAddress(url)
  const pages = maxPages.trim() === '' ? 0 : Number(maxPages)
  const pagesOk = Number.isInteger(pages) && pages >= 0 && pages <= 1_000_000

  const start = async () => {
    if (!address || !pagesOk) return
    setErr('')
    try {
      await addDoc(collection(db, 'crawlJobs'), { url: address, maxPages: pages, status: 'queued', stopRequested: false, requestedBy: me, requestedAt: serverTimestamp() })
      setUrl('')
      setMaxPages('')
    } catch {
      setErr(t('common.notSavedRetry'))
    }
  }
  const stop = (j: Job) => updateDoc(doc(db, 'crawlJobs', j.id), { stopRequested: true }).catch(() => setErr(t('common.notDone')))
  const resume = (j: Job) => updateDoc(doc(db, 'crawlJobs', j.id), { status: 'queued', stopRequested: false }).catch(() => setErr(t('common.notDone')))

  return (
    <section className="wordbank">
      <h2>{t('bank.title')}</h2>
      <p className="hint">{t('bank.hint')}</p>
      <p className={online ? 'status worker on' : 'status worker off'} role="status">
        <span className="dot" aria-hidden="true" /> {t(online ? 'bank.workerOn' : 'bank.workerOff')}
      </p>

      <form className="card form" onSubmit={(e) => { e.preventDefault(); void start() }}>
        <div className="grid2">
          <label className="field grow"><span>{t('bank.url')}</span>
            <input id="bank-url" dir="ltr" type="text" inputMode="url" placeholder="https://example.mv/" value={url} aria-invalid={url.trim() !== '' && !address} onChange={(e) => setUrl(e.target.value)} />
          </label>
          <label className="field"><span>{t('bank.maxPages')}</span>
            <input id="bank-max" dir="ltr" type="number" min={0} step={1} placeholder={t('bank.allPages')} value={maxPages} aria-invalid={!pagesOk} onChange={(e) => setMaxPages(e.target.value)} />
          </label>
        </div>
        <div className="actions">
          <button type="submit" className="primary" disabled={!address || !pagesOk}>{t('bank.crawl')}</button>
          {!online && <span className="hint">{t('bank.waitsForWorker')}</span>}
        </div>
        {err && <p className="problem" role="alert">{err}</p>}
      </form>

      <h3 className="bank-head">{t('bank.crawls')}</h3>
      {jobs.length === 0 ? <p className="empty">{t('bank.noCrawls')}</p> : (
        <ul className="app-list">
          {jobs.map((j) => (
            <li key={j.id} className="card">
              <div className="section-head">
                <bdi dir="ltr" className="url">{j.site || j.url}</bdi>
                <span className={'pill job-' + j.status}>{t(`bank.status.${j.status}` as UiKey)}{j.stopRequested && (j.status === 'queued' || j.status === 'running') ? ' …' : ''}</span>
              </div>
              <p className="tally">{t('bank.progress', { pages: j.pagesRead, words: j.newWords, left: j.queued })}</p>
              <p className="hint">{t.rich('bank.by', { who: <bdi dir="ltr">{j.requestedBy}</bdi> })}</p>
              {j.error && <p className="problem"><bdi dir="ltr">{j.error}</bdi></p>}
              <div className="actions">
                {(j.status === 'queued' || j.status === 'running') && !j.stopRequested && <button type="button" onClick={() => void stop(j)}>{t('bank.stop')}</button>}
                {(j.status === 'stopped' || j.status === 'failed') && <button type="button" onClick={() => void resume(j)}>{t('bank.resume')}</button>}
              </div>
            </li>
          ))}
        </ul>
      )}

      <h3 className="bank-head">{t('bank.words')}{total !== null && <span className="count"> ({total})</span>}</h3>
      <p className="hint">{t('bank.wordsHint')}</p>
      {words.length === 0 ? <p className="empty">{t('bank.noWords')}</p> : (
        <ul className="bank-words">
          {words.map((w) => (
            <li key={w.word} className={w.issues.length ? 'bank-word flagged' : 'bank-word'} title={w.issues.length ? w.issues.join(', ') : undefined}>
              <span className="dv-word">{w.word}</span>
              <bdi dir="ltr" className="hint">{w.site}</bdi>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
