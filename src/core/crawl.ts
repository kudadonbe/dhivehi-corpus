// The word-bank crawler's pure parts (scripts/crawl-words.ts does the network): URLs, robots.txt,
// the visible text and the links of an HTML page. No dependencies, so Node can run it directly.

/* ------------------------------------------------------------------ URLs */

// File types never fetched: the crawler reads HTML only.
const BINARY = /\.(?:jpe?g|png|gif|webp|avif|svg|ico|bmp|tiff?|pdf|docx?|xlsx?|pptx?|odt|zip|rar|7z|gz|tgz|tar|mp[34]|m4a|m4v|webm|ogg|wav|flac|mov|avi|mkv|wmv|exe|msi|apk|dmg|iso|woff2?|ttf|otf|eot|css|js|json|xml|rss|atom|txt|csv)$/i

// The form a page is remembered by: http(s) only, no fragment, lower-case host, no default port.
// null: not a page to crawl (another scheme, a binary file, not a URL).
export function canonicalUrl(href: string, base?: string): string | null {
  let u: URL
  try {
    u = base === undefined ? new URL(href) : new URL(href, base)
  } catch {
    return null
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  if (u.username || u.password) return null
  if (BINARY.test(u.pathname)) return null
  u.hash = ''
  return u.toString()
}

// Hosts count as the same site with or without "www.".
// An address typed on the site (Word bank), as the page to start a crawl from: https:// added when
// left out; null if it is not a web page address.
export function crawlAddress(typed: string): string | null {
  const t = typed.trim()
  if (!t || /\s/.test(t)) return null
  const u = canonicalUrl(/^https?:\/\//i.test(t) ? t : 'https://' + t)
  return u && new URL(u).hostname.includes('.') ? u : null
}

export const siteOf = (host: string) => host.toLowerCase().replace(/^www\./, '')

/* ------------------------------------------------------------------ robots.txt */

export interface Robots {
  rules: { allow: boolean; path: string }[]
  crawlDelay: number | null // seconds
}

// The rules for our user agent from a robots.txt: the group naming our product token if there is
// one, else the "*" group. Allow and Disallow with * and $ wildcards; Crawl-delay.
export function parseRobots(txt: string, product: string): Robots {
  const groups: { agents: string[]; rules: Robots['rules']; crawlDelay: number | null }[] = []
  let cur: (typeof groups)[number] | null = null
  let lastWasAgent = false
  for (const line of txt.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z-]+)\s*:\s*(.*?)\s*$/.exec(line.replace(/#.*/, ''))
    if (!m) continue
    const key = m[1].toLowerCase()
    const value = m[2]
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) {
        cur = { agents: [], rules: [], crawlDelay: null }
        groups.push(cur)
      }
      cur.agents.push(value.toLowerCase())
      lastWasAgent = true
      continue
    }
    lastWasAgent = false
    if (!cur) continue
    if (key === 'allow' || key === 'disallow') {
      if (value) cur.rules.push({ allow: key === 'allow', path: value })
    } else if (key === 'crawl-delay') {
      const n = Number(value)
      if (Number.isFinite(n) && n >= 0) cur.crawlDelay = n
    }
  }
  const p = product.toLowerCase()
  const pick = groups.filter((g) => g.agents.some((a) => a !== '*' && p.startsWith(a)))
  const chosen = pick.length ? pick : groups.filter((g) => g.agents.includes('*'))
  return {
    rules: chosen.flatMap((g) => g.rules),
    crawlDelay: chosen.reduce<number | null>((d, g) => (g.crawlDelay === null ? d : Math.max(d ?? 0, g.crawlDelay)), null),
  }
}

function ruleRegex(path: string): RegExp {
  const anchored = path.endsWith('$')
  const body = (anchored ? path.slice(0, -1) : path)
    .split('*')
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*')
  return new RegExp('^' + body + (anchored ? '$' : ''))
}

// May we fetch this path (+ query)? The longest matching rule wins; Allow wins a tie; no rule: yes.
export function robotsAllows(r: Robots, pathAndQuery: string): boolean {
  let best: { allow: boolean; len: number } | null = null
  for (const rule of r.rules) {
    if (!ruleRegex(rule.path).test(pathAndQuery)) continue
    const len = rule.path.length
    if (!best || len > best.len || (len === best.len && rule.allow)) best = { allow: rule.allow, len }
  }
  return best ? best.allow : true
}

/* ------------------------------------------------------------------ HTML */

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', zwnj: '\u200C', zwj: '\u200D', shy: '\u00AD', ndash: '\u2013', mdash: '\u2014', hellip: '\u2026', laquo: '\u00AB', raquo: '\u00BB', lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201C', rdquo: '\u201D' }

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (all, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : ' '
    }
    return NAMED[e.toLowerCase()] ?? all
  })
}

// The text a reader sees: comments, script, style, noscript, template, svg and head left out,
// every tag a space, entities decoded.
export function htmlText(html: string): string {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|template|svg|head)\b[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<[^>]*>/g, ' '),
  )
}

// The pages an HTML page links to (a href), resolved against its <base href> or its own URL,
// canonical, deduplicated, in page order. rel="nofollow" links are skipped.
export function htmlLinks(html: string, pageUrl: string): string[] {
  const clean = html.replace(/<!--[\s\S]*?-->/g, ' ')
  const baseTag = /<base\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(clean)
  const base = (baseTag && canonicalUrl(decodeEntities(baseTag[1] ?? baseTag[2] ?? baseTag[3] ?? ''), pageUrl)) || pageUrl
  const out = new Set<string>()
  for (const m of clean.matchAll(/<a\b([^>]*)>/gi)) {
    const attrs = m[1]
    if (/\brel\s*=\s*["']?[^"'>]*\bnofollow\b/i.test(attrs)) continue
    const h = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs)
    if (!h) continue
    const u = canonicalUrl(decodeEntities((h[1] ?? h[2] ?? h[3] ?? '').trim()), base)
    if (u) out.add(u)
  }
  return [...out]
}

// Does this page ask robots not to follow its links / not to index it? (<meta name="robots">)
export function metaRobots(html: string): { noindex: boolean; nofollow: boolean } {
  let noindex = false
  let nofollow = false
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (!/\bname\s*=\s*["']?robots\b/i.test(m[0])) continue
    const c = /\bcontent\s*=\s*["']([^"']*)/i.exec(m[0])?.[1].toLowerCase() ?? ''
    if (/\bnoindex\b|\bnone\b/.test(c)) noindex = true
    if (/\bnofollow\b|\bnone\b/.test(c)) nofollow = true
  }
  return { noindex, nofollow }
}
