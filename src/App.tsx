import { useState } from 'react'
import { LogoMark, LogoName } from './components/Logo'
import { useAuth } from './auth'
import { configured } from './firebase'
import { Apps } from './components/Apps'
import { Editors } from './components/Editors'
import { Grammar } from './components/Grammar'
import { Labels } from './components/Labels'
import { Lexicon } from './components/Lexicon'
import { Look } from './components/Look'
import { WordBank } from './components/WordBank'
import { useT } from './ui/i18n'
import type { UiKey } from './ui/text'

type View = 'labels' | 'apps' | 'lexicon' | 'wordbank' | 'grammar' | 'editors'

export default function App() {
  const { ready, user, email, editor, admin, error, signIn, signOut } = useAuth()
  const t = useT()
  const [view, setView] = useState<View>('labels')
  const [look, setLook] = useState(false)
  const tabs: [View, UiKey][] = [['labels', 'nav.labels'], ['apps', 'nav.apps'], ['lexicon', 'nav.lexicon'], ['wordbank', 'nav.wordbank'], ['grammar', 'nav.grammar'], ...(admin ? [['editors', 'nav.editors'] as [View, UiKey]] : [])]
  const Email = <bdi dir="ltr">{email}</bdi>

  return (
    <div className="shell">
      <header className="top">
        <div className="brand">
          <span className="mark" aria-hidden="true"><LogoMark /></span>
          <div>
            <h1><LogoName /><span className="sr">{t('app.title')}</span></h1>
            <p className="tag">{t('app.tagline')}</p>
          </div>
        </div>
        <div className="who">
          {user && <>{Email}<button type="button" className="quiet" onClick={signOut}>{t('auth.signOut')}</button></>}
          <button type="button" className="quiet" aria-expanded={look} onClick={() => setLook((v) => !v)}>{t('look.open')}</button>
        </div>
      </header>
      {look && <Look onClose={() => setLook(false)} />}

      {!configured ? (
        <main className="gate"><h2>{t('gate.notSetUp.title')}</h2><p>{t.rich('gate.notSetUp.body', { file: <code>.env.local</code>, doc: <code>docs/SETUP.md</code> })}</p></main>
      ) : !ready ? (
        <main className="gate"><p>{t('gate.loading')}</p></main>
      ) : !user ? (
        <main className="gate">
          <h2>{t('gate.welcome.title')}</h2>
          <p>{t('gate.welcome.body')}</p>
          <button type="button" className="primary" onClick={signIn}>{t('auth.signIn')}</button>
          {error && <p className="problem" role="alert">{t('auth.error')}</p>}
        </main>
      ) : !editor ? (
        <main className="gate"><h2>{t('gate.notEditor.title')}</h2><p>{t.rich('gate.notEditor.body', { email: Email })}</p></main>
      ) : (
        <>
          <nav className="tabs" aria-label={t('nav.aria')}>
            {tabs.map(([id, label]) => <button key={id} type="button" aria-current={view === id ? 'page' : undefined} onClick={() => setView(id)}>{t(label)}</button>)}
          </nav>
          <main>
            {view === 'labels' && <Labels />}
            {view === 'apps' && <Apps admin={admin} />}
            {view === 'lexicon' && <Lexicon />}
            {view === 'wordbank' && <WordBank me={email} />}
            {view === 'grammar' && <Grammar />}
            {view === 'editors' && admin && <Editors me={email} />}
          </main>
        </>
      )}
    </div>
  )
}
