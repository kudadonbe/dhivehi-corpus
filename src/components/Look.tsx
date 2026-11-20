import { useEffect, useState } from 'react'
import { useT } from '../ui/i18n'
import { ACCENTS, applyLook, DEFAULT_LOOK, FONTS, loadLook, LOCAL_FONTS, saveLook, THEMES, type Accent, type FontId, type Look as LookT, type Theme } from '../ui/look'

// The appearance panel: fonts, light or dark, accent colour. Changes show at once and stay in this browser.
export function Look({ onClose }: { onClose: () => void }) {
  const t = useT()
  const [look, setLook] = useState<LookT>(loadLook)
  useEffect(() => { applyLook(look); saveLook(look) }, [look])
  const set = (p: Partial<LookT>) => setLook((l) => ({ ...l, ...p }))
  const fontOption = (f: FontId) => <option key={f} value={f}>{t(`font.${f}`)}{LOCAL_FONTS.includes(f) ? ' *' : ''}</option>

  return (
    <section className="card look" aria-labelledby="look-title">
      <div className="section-head">
        <h2 id="look-title">{t('look.title')}</h2>
        <button type="button" className="quiet" onClick={onClose}>{t('common.close')}</button>
      </div>
      <div className="grid2">
        <label className="field"><span>{t('look.textFont')}</span>
          <select value={look.text} onChange={(e) => set({ text: e.target.value as FontId })}>{FONTS.map(fontOption)}</select>
        </label>
        <label className="field"><span>{t('look.wordFont')}</span>
          <select value={look.word} onChange={(e) => set({ word: e.target.value as FontId })}>{FONTS.map(fontOption)}</select>
        </label>
        <label className="field"><span>{t('look.headFont')}</span>
          <select value={look.head} onChange={(e) => set({ head: e.target.value as FontId })}>{FONTS.map(fontOption)}</select>
        </label>
        <label className="field"><span>{t('look.exampleFont')}</span>
          <select value={look.example} onChange={(e) => set({ example: e.target.value as FontId })}>{FONTS.map(fontOption)}</select>
        </label>
      </div>
      <p className="hint">{t('look.localHint')}</p>
      <p className="look-sample"><span className="sample-head">{t('look.sampleHead')}</span><br />{t('look.sampleText')}<br /><span className="dv-word">{t('look.sampleWords')}</span><br /><span className="dv-example">{t('look.sampleExample')}</span></p>
      <fieldset className="look-set">
        <legend>{t('look.theme')}</legend>
        <div className="chips">
          {THEMES.map((m: Theme) => <button key={m} type="button" className="chip" aria-pressed={look.theme === m} onClick={() => set({ theme: m })}>{t(`look.theme.${m}`)}</button>)}
        </div>
      </fieldset>
      <fieldset className="look-set">
        <legend>{t('look.accent')}</legend>
        <div className="chips">
          {(Object.keys(ACCENTS) as Accent[]).map((a) => (
            <button key={a} type="button" className="chip" aria-pressed={look.accent === a} onClick={() => set({ accent: a })}>
              <span className="swatch" style={{ background: ACCENTS[a][0] }} aria-hidden="true" />{t(`look.accent.${a}`)}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="actions"><button type="button" onClick={() => setLook(DEFAULT_LOOK)}>{t('look.reset')}</button></div>
    </section>
  )
}
