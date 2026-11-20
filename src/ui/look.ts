// How the site looks for this person: fonts, light or dark, and the accent colour. Kept in this
// browser only (localStorage); a missing or broken entry falls back to the defaults. The panel is
// src/components/Look.tsx; the faces are declared in src/index.css.

export const FONTS = ['dhanbumaa', 'bodu', 'magey', 'faruma', 'waheed', 'faseyha', 'typewriter', 'noto'] as const
export type FontId = (typeof FONTS)[number]

// CSS family per choice. Magey Huseynu, Faruma, MV Waheed, MV Faseyha and MV Typewriter are not shipped with the
// site (their licences do not say they may be): they show where the computer has them installed,
// through the local() faces in index.css, and fall back to Dhanbumaa elsewhere.
const FAMILY: Record<FontId, string> = {
  dhanbumaa: '"Dhanbumaa"',
  bodu: '"MV Bodu"',
  magey: '"Local Magey Huseynu"',
  faruma: '"Local Faruma"',
  waheed: '"Local MV Waheed"',
  faseyha: '"Local MV Faseyha"',
  typewriter: '"Local MV Typewriter"',
  noto: '"Noto Sans Thaana"',
}
export const LOCAL_FONTS: readonly FontId[] = ['magey', 'faruma', 'waheed', 'faseyha', 'typewriter']

export const THEMES = ['auto', 'light', 'dark'] as const
export type Theme = (typeof THEMES)[number]

// Accent: the colour of the main buttons, the current tab and problems. [light, dark] pairs, each
// checked for contrast with --accent-ink (white on light, page colour on dark).
export const ACCENTS = { red: ['#a3271f', '#e0574c'], sea: ['#1c5a96', '#6aa8ea'], lagoon: ['#0f6b6b', '#4cc0bd'], palm: ['#2f6b1f', '#7cc56a'] } as const
export type Accent = keyof typeof ACCENTS

// text: the interface (buttons, tabs, labels); word: the words themselves (lexicon, word bank, app
// labels); head: headings; example: example sentences.
export interface Look { text: FontId; word: FontId; head: FontId; example: FontId; theme: Theme; accent: Accent }
export const DEFAULT_LOOK: Look = { text: 'magey', word: 'dhanbumaa', head: 'bodu', example: 'typewriter', theme: 'auto', accent: 'red' }

const KEY = 'corpus.look'

export function loadLook(): Look {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof Look, unknown>>
    const pick = <T extends string>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d)
    return {
      text: pick(raw.text, FONTS, DEFAULT_LOOK.text),
      word: pick(raw.word, FONTS, DEFAULT_LOOK.word),
      head: pick(raw.head, FONTS, DEFAULT_LOOK.head),
      example: pick(raw.example, FONTS, DEFAULT_LOOK.example),
      theme: pick(raw.theme, THEMES, DEFAULT_LOOK.theme),
      accent: pick(raw.accent, Object.keys(ACCENTS) as Accent[], DEFAULT_LOOK.accent),
    }
  } catch {
    return DEFAULT_LOOK
  }
}

export function saveLook(look: Look) {
  try { localStorage.setItem(KEY, JSON.stringify(look)) } catch { /* private window: this visit only */ }
}

const darkQuery = () => (typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null)

export function applyLook(look: Look) {
  const root = document.documentElement
  const s = root.style
  // A face the computer lacks (the local ones) falls back to Dhanbumaa, then Noto Sans Thaana.
  const stack = (f: FontId) => `${FAMILY[f]}, "Dhanbumaa", "Noto Sans Thaana", var(--font-ui)`
  s.setProperty('--font-dv', stack(look.text))
  s.setProperty('--font-word', stack(look.word))
  s.setProperty('--font-dv-head', stack(look.head))
  s.setProperty('--font-example', stack(look.example))
  if (look.theme === 'auto') delete root.dataset.theme
  else root.dataset.theme = look.theme
  const dark = look.theme === 'dark' || (look.theme === 'auto' && !!darkQuery()?.matches)
  if (look.accent === DEFAULT_LOOK.accent) s.removeProperty('--accent')
  else s.setProperty('--accent', ACCENTS[look.accent][dark ? 1 : 0])
}

// Keeps the accent right when the device switches between light and dark.
export function watchDevice(get: () => Look) {
  const q = darkQuery()
  const on = () => applyLook(get())
  q?.addEventListener('change', on)
  return () => q?.removeEventListener('change', on)
}
