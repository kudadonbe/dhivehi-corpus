// The polite crawl loop, shared by scripts/crawl-words.ts (a bank file on disk) and
// scripts/crawl-worker.ts (crawls started from the site, words into Firestore). The pure parts
// (URLs, robots.txt, HTML) are in src/core/crawl.ts; this file does the network.
//
// Polite: robots.txt (Allow, Disallow, Crawl-delay), one request per host every delayMs or the
// Crawl-delay if longer, HTML only, 3 MB and 20 s per page at most, the start sites only unless
// allHosts. Breadth first, each URL once.
import { canonicalUrl, htmlLinks, metaRobots, parseRobots, robotsAllows, siteOf, type Robots } from '../src/core/crawl.ts'

export const PRODUCT = 'dhivehi-corpus-wordbank'
export const USER_AGENT = PRODUCT + '/0.2 (+https://github.com/kudadonbe/dhivehi-corpus)'
const MAX_BYTES = 3 * 1024 * 1024
const TIMEOUT_MS = 20_000

export interface CrawlOptions {
  delayMs: number // between two requests to one host
  allHosts: boolean // follow links off the start sites
  maxPages: number // pages handed to onPage before stopping (Infinity: the whole site)
  maxFetches: number // requests in all (Infinity: no limit)
}

// Where a crawl stands, so it can stop and carry on later: the URLs still to fetch, and every URL
// already queued or fetched.
export interface CrawlState {
  queue: string[]
  seen: string[]
}

export interface CrawlHooks {
  // A page to read (HTML, allowed, not noindex). Returns true if it counted towards maxPages.
  onPage: (finalUrl: string, html: string) => Promise<boolean> | boolean
  shouldStop?: () => boolean
  log?: (msg: string) => void
  // Called every checkpointEvery pages and at the end, with the state to save.
  checkpoint?: (state: CrawlState, stats: CrawlStats) => Promise<void> | void
}

export interface CrawlStats {
  fetched: number
  pages: number // counted by onPage
  skipped: number
  queued: number // still to fetch
  finished: boolean // the queue ran out: the whole site was read
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// Read a body up to MAX_BYTES; null if it is larger.
async function readCapped(res: Response): Promise<Uint8Array | null> {
  const len = Number(res.headers.get('content-length') ?? 0)
  if (len > MAX_BYTES) {
    await res.body?.cancel()
    return null
  }
  if (!res.body) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of res.body as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength
    if (size > MAX_BYTES) return null
    chunks.push(chunk)
  }
  const buf = new Uint8Array(size)
  let o = 0
  for (const c of chunks) {
    buf.set(c, o)
    o += c.byteLength
  }
  return buf
}

function decode(bytes: Uint8Array, contentType: string): string {
  const cs = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1] ?? 'utf-8'
  try {
    return new TextDecoder(cs).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

function get(url: string, accept: string) {
  return fetch(url, {
    headers: { 'user-agent': USER_AGENT, accept, 'accept-language': 'dv,en;q=0.5' },
    redirect: 'follow',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
}

// Crawl from the start URLs (or carry on from `state`), handing each readable page to onPage.
export async function crawl(starts: string[], opts: CrawlOptions, hooks: CrawlHooks, state?: CrawlState, checkpointEvery = 10): Promise<CrawlStats> {
  const log = hooks.log ?? (() => {})
  const startSites = new Set(starts.map((u) => siteOf(new URL(u).hostname)))
  const onSite = (u: URL) => opts.allHosts || startSites.has(siteOf(u.hostname))
  const nextAt = new Map<string, number>() // host → earliest time of its next request
  const robotsCache = new Map<string, Robots>()

  async function wait(host: string, gapMs: number) {
    const t = nextAt.get(host) ?? 0
    const now = Date.now()
    if (t > now) await sleep(t - now)
    nextAt.set(host, Date.now() + gapMs)
  }

  async function robotsFor(origin: string): Promise<Robots> {
    const cached = robotsCache.get(origin)
    if (cached) return cached
    let r: Robots = { rules: [], crawlDelay: null }
    try {
      await wait(new URL(origin).host, opts.delayMs)
      const res = await get(origin + '/robots.txt', 'text/plain')
      if (res.ok) {
        const bytes = await readCapped(res)
        if (bytes) r = parseRobots(decode(bytes, res.headers.get('content-type') ?? ''), PRODUCT)
      } else if (res.status === 401 || res.status === 403) {
        r = { rules: [{ allow: false, path: '/' }], crawlDelay: null } // treat as "keep out"
        await res.body?.cancel()
      } else {
        await res.body?.cancel()
      }
    } catch {
      // unreachable robots.txt: no rules, as is usual
    }
    robotsCache.set(origin, r)
    return r
  }

  const queue: string[] = state ? [...state.queue] : [...new Set(starts)]
  const seen = new Set<string>(state ? state.seen : queue)
  const stats: CrawlStats = { fetched: 0, pages: 0, skipped: 0, queued: queue.length, finished: false }
  const snapshot = (): CrawlState => ({ queue: [...queue], seen: [...seen] })
  const save = async () => {
    stats.queued = queue.length
    await hooks.checkpoint?.(snapshot(), { ...stats })
  }

  while (queue.length && stats.pages < opts.maxPages && stats.fetched < opts.maxFetches && !hooks.shouldStop?.()) {
    const url = queue.shift() as string
    const u = new URL(url)
    const robots = await robotsFor(u.origin)
    if (!robotsAllows(robots, u.pathname + u.search)) {
      stats.skipped++
      continue
    }
    await wait(u.host, Math.max(opts.delayMs, (robots.crawlDelay ?? 0) * 1000))
    stats.fetched++
    let html: string
    let finalUrl = url
    try {
      const res = await get(url, 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1')
      const ct = res.headers.get('content-type') ?? ''
      if (res.url) finalUrl = canonicalUrl(res.url) ?? url
      if (!res.ok || !/^(text\/html|application\/xhtml\+xml)\b/i.test(ct) || !onSite(new URL(finalUrl))) {
        await res.body?.cancel()
        stats.skipped++
        log(`skip ${res.status} ${ct.split(';')[0] || '?'} ${url}`)
        continue
      }
      const bytes = await readCapped(res)
      if (!bytes) {
        stats.skipped++
        log(`skip too large ${url}`)
        continue
      }
      html = decode(bytes, ct)
    } catch (e) {
      stats.skipped++
      log(`skip error ${(e as Error).name} ${url}`)
      continue
    }

    const meta = metaRobots(html)
    if (!meta.nofollow) {
      for (const link of htmlLinks(html, finalUrl)) {
        if (seen.has(link) || !onSite(new URL(link))) continue
        seen.add(link)
        queue.push(link)
      }
    }
    if (finalUrl !== url) seen.add(finalUrl)
    if (meta.noindex) continue
    if (await hooks.onPage(finalUrl, html)) {
      stats.pages++
      if (stats.pages % checkpointEvery === 0) await save()
    }
  }
  stats.finished = queue.length === 0
  await save()
  return stats
}
