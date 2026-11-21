import { SAMPLE_ROOT, SAMPLE_SENTENCE, SAMPLE_WORDS, TERMS, wordText, type Segment, type TermId } from '../core/grammar'
import { useT } from '../ui/i18n'

// The Grammar tab: a placeholder showing how a root, the words built on it, and a sentence's
// structure will look. Content and the grammar names are in src/core/grammar.ts.

// A grammar name: the Dhivehi one, or the English one marked "to come" until the books are in.
function Term({ id }: { id: TermId }) {
  const t = useT()
  const term = TERMS[id]
  return term.dv
    ? <span className="term">{term.dv}</span>
    : <span className="term pending" title={t('gram.termToCome')}><bdi dir="ltr" lang="en">{term.en}</bdi></span>
}
const termText = (id: TermId) => TERMS[id].dv || TERMS[id].en

function Parts({ segments }: { segments: Segment[] }) {
  return <>{segments.map((s, i) => <span key={i} className={'seg-' + s.kind}>{s.text}</span>)}</>
}

export function Grammar() {
  const t = useT()
  return (
    <section className="grammar">
      <div className="section-head">
        <h2>{t('gram.title')}</h2>
        <span className="pill new">{t('gram.sample')}</span>
      </div>
      <p className="hint">{t('gram.intro')}</p>

      <div className="card gram-root">
        <span className="gram-root-letters dv-word">{SAMPLE_ROOT.thaana}</span>
        <dl>
          <dt><Term id="root" /></dt><dd><bdi dir="ltr">{SAMPLE_ROOT.latin}</bdi></dd>
          <dt>{t('gram.meaning')}</dt><dd><span className="dv-word">{SAMPLE_ROOT.meaningDv}</span> · <bdi dir="ltr" lang="en">{SAMPLE_ROOT.meaningEn}</bdi></dd>
          <dt>{t('gram.words')}</dt><dd>{SAMPLE_WORDS.length}</dd>
        </dl>
      </div>

      <h3>{t.rich('gram.familyH', { root: <span className="dv-word seg-root">{SAMPLE_ROOT.thaana}</span> })}</h3>
      <p className="gram-legend">
        <span className="key seg-root-key"><Term id="root" /></span>
        <span className="key seg-ending-key"><Term id="ending" /></span>
        <span className="key seg-partner-key"><Term id="compoundPart" /></span>
      </p>
      <div className="gram-scroll">
        <table className="gram-table">
          <thead><tr><th>{t('gram.col.word')}</th><th>{t('gram.col.built')}</th><th>{t('gram.col.kind')}</th><th>{t('gram.col.meaning')}</th></tr></thead>
          <tbody>
            {SAMPLE_WORDS.map((w) => (
              <tr key={wordText(w.segments)}>
                <td className="gram-word dv-word"><Parts segments={w.segments} /></td>
                <td><bdi dir="ltr" className="gram-latin">{w.latin}</bdi></td>
                <td><span className="gram-terms">{w.terms.map((id) => <Term key={id} id={id} />)}</span></td>
                <td><bdi dir="ltr" lang="en">{w.meaningEn}</bdi></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>{t('gram.sentenceH')}</h3>
      <p className="dv-example gram-sentence">{SAMPLE_SENTENCE.tokens.map((x) => wordText(x.segments)).join(' ')}</p>
      <p className="hint"><bdi dir="ltr" lang="en">{SAMPLE_SENTENCE.translationEn}</bdi> {t('gram.sentenceHint')}</p>
      <div className="gram-scroll card gram-tree"><Tree /></div>
      <p className="hint">{t('gram.namesNote')}</p>
    </section>
  )
}

// The sentence as a dependency tree, right to left: an arc from each word's head to the word,
// named by its part in the sentence.
function Tree() {
  const toks = SAMPLE_SENTENCE.tokens
  const COL = 170
  const W = toks.length * COL + 40
  const x = (i: number) => W - 20 - (i + 0.5) * COL
  const maxSpan = Math.max(1, ...toks.map((tk, i) => (tk.head < 0 ? 0 : Math.abs(tk.head - i))))
  const base = 40 + maxSpan * 42 // where arcs land, above the words
  const H = base + 110
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} role="img" aria-label={toks.map((tk) => `${wordText(tk.segments)}${tk.role ? ' (' + termText(tk.role) + ')' : ''}`).join(' ')}>
      <defs>
        <marker id="gram-arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" className="gram-arrow" /></marker>
      </defs>
      {toks.map((tk, i) => {
        if (tk.head < 0 || !tk.role) return null
        const span = Math.abs(tk.head - i)
        const top = base - 30 - span * 42
        const a = x(tk.head)
        const b = x(i)
        return (
          <g key={'arc' + i}>
            <path className="gram-arc" d={`M${a},${base} C${a},${top} ${b},${top} ${b},${base}`} markerEnd="url(#gram-arrow)" />
            <text className="gram-role" x={(a + b) / 2} y={base - 8 - span * 32} textAnchor="middle">{termText(tk.role)}</text>
          </g>
        )
      })}
      {toks.map((tk, i) => (
        <g key={'tok' + i} textAnchor="middle">
          <text className={'gram-tok dv-example' + (tk.head < 0 ? ' gram-head' : '')} x={x(i)} y={base + 42} direction="rtl">
            {tk.segments.map((s, j) => <tspan key={j} className={'seg-' + s.kind}>{s.text}</tspan>)}
          </text>
          <text className="gram-gloss" x={x(i)} y={base + 70} lang="en">{tk.glossEn}</text>
          <text className="gram-tags" x={x(i)} y={base + 94}>{tk.terms.map(termText).join(' · ')}</text>
        </g>
      ))}
    </svg>
  )
}
