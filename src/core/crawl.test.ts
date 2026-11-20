import { describe, expect, it } from 'vitest'
import { canonicalUrl, crawlAddress, decodeEntities, htmlLinks, htmlText, metaRobots, parseRobots, robotsAllows, siteOf } from './crawl'
import { extractWords } from './words'

const UA = 'dhivehi-corpus-wordbank/0.1'

describe('URLs', () => {
  it('keeps http(s) pages, drops the fragment, lower-cases the host', () => {
    expect(canonicalUrl('https://PSMnews.mv:443/news/1?x=2#top')).toBe('https://psmnews.mv/news/1?x=2')
    expect(canonicalUrl('/a/b', 'https://example.mv/c/d')).toBe('https://example.mv/a/b')
  })
  it('refuses other schemes, binaries and junk', () => {
    expect(canonicalUrl('mailto:x@example.mv')).toBeNull()
    expect(canonicalUrl('javascript:void(0)', 'https://example.mv/')).toBeNull()
    expect(canonicalUrl('https://example.mv/photo.JPG')).toBeNull()
    expect(canonicalUrl('https://example.mv/report.pdf')).toBeNull()
    expect(canonicalUrl('https://user:pw@example.mv/')).toBeNull()
    expect(canonicalUrl('not a url')).toBeNull()
  })
  it('treats www. as the same site', () => {
    expect(siteOf('www.Mihaaru.com')).toBe(siteOf('mihaaru.com'))
  })
})

describe('robots.txt', () => {
  const txt = [
    '# comment',
    'User-agent: Googlebot',
    'Disallow: /',
    '',
    'User-agent: *',
    'Disallow: /admin/',
    'Disallow: /search',
    'Allow: /admin/public/',
    'Disallow: /*.php$',
    'Crawl-delay: 3',
  ].join('\n')
  it('uses the * group when ours is not named', () => {
    const r = parseRobots(txt, UA)
    expect(r.crawlDelay).toBe(3)
    expect(robotsAllows(r, '/news/123')).toBe(true)
    expect(robotsAllows(r, '/admin/x')).toBe(false)
    expect(robotsAllows(r, '/admin/public/x')).toBe(true)
    expect(robotsAllows(r, '/search?q=1')).toBe(false)
    expect(robotsAllows(r, '/a/index.php')).toBe(false)
    expect(robotsAllows(r, '/a/index.php?x')).toBe(true)
  })
  it('uses our own group when it is named', () => {
    const r = parseRobots('User-agent: *\nDisallow:\n\nUser-agent: dhivehi-corpus-wordbank\nDisallow: /', UA)
    expect(robotsAllows(r, '/')).toBe(false)
  })
  it('allows everything with no rules or an empty Disallow', () => {
    expect(robotsAllows(parseRobots('', UA), '/x')).toBe(true)
    expect(robotsAllows(parseRobots('User-agent: *\nDisallow:', UA), '/x')).toBe(true)
  })
  it('lets several agents share a group', () => {
    const r = parseRobots('User-agent: a\nUser-agent: *\nDisallow: /p', UA)
    expect(robotsAllows(r, '/p/1')).toBe(false)
  })
})

describe('HTML', () => {
  const html = `<!doctype html><html><head><title>ސުރުޚީ</title><style>.a{}</style></head>
  <body><script>var s = "ސްކްރިޕްޓް"</script><!-- ކޮމެންޓް --><noscript>ނޯސްކްރިޕްޓް</noscript>
  <h1>ދިވެހި&nbsp;ކޯޓު</h1><p>ޤާނޫނު&#x60C; އަދާލަތު &amp; <b>ޢަދުލު</b>&#1924;</p>
  <a href="/news/1">ޚަބަރު</a> <a href='https://other.mv/x#y'>x</a> <a href="mailto:a@b.mv">m</a>
  <a rel="nofollow" href="/login">l</a> <a href=/news/1>again</a></body></html>`

  it('reads only the visible text', () => {
    expect(extractWords(htmlText(html))).toEqual(['ދިވެހި', 'ކޯޓު', 'ޤާނޫނު', 'އަދާލަތު', 'ޢަދުލު', 'ބ', 'ޚަބަރު'])
  })
  it('decodes entities', () => {
    expect(decodeEntities('a&amp;b &lt;c&gt; &#1924;&#x0780; &unknown; &#0;')).toBe('a&b <c> ބހ &unknown;  ')
  })
  it('finds the links, resolved and deduplicated, nofollow skipped', () => {
    expect(htmlLinks(html, 'https://example.mv/')).toEqual(['https://example.mv/news/1', 'https://other.mv/x'])
  })
  it('honours <base href>', () => {
    expect(htmlLinks('<base href="https://example.mv/dv/"><a href="a">x</a>', 'https://example.mv/')).toEqual(['https://example.mv/dv/a'])
  })
  it('reads meta robots', () => {
    expect(metaRobots('<meta name="robots" content="noindex, nofollow">')).toEqual({ noindex: true, nofollow: true })
    expect(metaRobots('<meta name="description" content="noindex">')).toEqual({ noindex: false, nofollow: false })
  })
})

describe('crawlAddress', () => {
  it('takes an address as typed, adding https:// when left out', () => {
    expect(crawlAddress('mihaaru.com')).toBe('https://mihaaru.com/')
    expect(crawlAddress('  https://sun.mv/news ')).toBe('https://sun.mv/news')
  })
  it('refuses what is not a web address', () => {
    expect(crawlAddress('')).toBeNull()
    expect(crawlAddress('ftp://x.mv/')).toBeNull()
    expect(crawlAddress('hello')).toBeNull()
    expect(crawlAddress('two words.mv')).toBeNull()
  })
})

