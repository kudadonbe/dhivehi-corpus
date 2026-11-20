"""Shared helpers for the export scripts: find the Dhivehi in an app's code and write the corpus
import format (docs/API.md section 5). Used by export-madhoshi.py and export-fc-website.py;
export-fc-eforms.py predates it and keeps its own copy of key() and norm().

Keys are textKey(text) (src/core/strings.ts): "t:" + 16 hex of SHA-256 of the NFC text with
whitespace collapsed. Every client computes the same, so these apps are "text" style.
"""
import collections, hashlib, json, re, sys, unicodedata

TH = re.compile("[ހ-޿]")
# Thaana letters only: a string of fili or one letter is a character table, not wording.
LETTERS = re.compile("[ހ-ޥ]")


def norm(s):
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", s)).strip()


def key(s):
    return "t:" + hashlib.sha256(norm(s).encode("utf-8")).hexdigest()[:16]


def wording(s):
    """Dhivehi worth reviewing: at least two Thaana letters."""
    return len(LETTERS.findall(s)) >= 2


class Strings:
    def __init__(self):
        self.out = collections.OrderedDict()

    def add(self, text, where, group, context="", en=""):
        text = norm(text)
        if not wording(text):
            return
        k = key(text)
        e = self.out.get(k)
        if e is None:
            e = self.out[k] = {"key": k, "dv": text, "where": [], "group": group, "context": context}
            if en:
                e["en"] = norm(en)
        if len(e["where"]) < 40 and where not in e["where"]:
            e["where"].append(where)

    def write(self, app, name):
        doc = {"format": "dhivehi-corpus/strings-1", "app": app, "name": name, "keyStyle": "text", "strings": list(self.out.values())}
        sys.stdout.reconfigure(encoding="utf-8")
        json.dump(doc, sys.stdout, ensure_ascii=False, indent=1)
        print()
        groups = collections.Counter(e["group"].split(":")[0] for e in self.out.values())
        print(len(self.out), "strings:", dict(groups), file=sys.stderr)


# ---- code: string literals, comments skipped

def _scan(src, quotes, line_comment, block=("/*", "*/")):
    """(line, quote, body) for each string literal; comments are skipped."""
    i, n, line = 0, len(src), 1
    while i < n:
        c = src[i]
        if c == "\n":
            line += 1
            i += 1
        elif any(src.startswith(lc, i) for lc in line_comment):
            j = src.find("\n", i)
            i = n if j < 0 else j
        elif block and src.startswith(block[0], i):
            j = src.find(block[1], i + len(block[0]))
            j = n if j < 0 else j + len(block[1])
            line += src.count("\n", i, j)
            i = j
        elif c in quotes:
            start, j = line, i + 1
            while j < n and src[j] != c:
                if src[j] == "\\" and c != "`":
                    j += 1
                j += 1
            body = src[i + 1 : j]
            line += body.count("\n")
            yield start, c, body
            i = j + 1
        else:
            i += 1


def unescape(body, quote):
    if quote == "`":
        return body
    return re.sub(r"\\(.)", lambda m: {"n": "\n", "t": "\t"}.get(m.group(1), m.group(1)), body)


def go_literals(src):
    for line, q, body in _scan(src, '"`', ("//",)):
        yield line, unescape(body, q)


LIT = re.compile(r"""'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`([^`]*)`""")


def js_literals(src):
    """Per line, so an apostrophe in a regex or a comment cannot throw the rest off. A literal
    holding markup is read as markup (its text, not its tags)."""
    for ln, line in enumerate(src.split("\n"), 1):
        code = re.sub(r"(^|\s)//.*$", "", line)
        for m in LIT.finditer(code):
            q = "'" if m.group(1) is not None else '"' if m.group(2) is not None else "`"
            body = unescape(next(g for g in m.groups() if g is not None), q)
            if TAG.search(body):
                for _, t, _kind in html_strings(body):
                    yield ln, t
            else:
                yield ln, body


def php_literals(src):
    for line, q, body in _scan(src, "\"'", ("//", "#")):
        yield line, unescape(body, q)


# ---- markup: text and attribute values

INLINE = {"a", "abbr", "b", "bdi", "bdo", "br", "code", "em", "i", "kbd", "mark", "q", "s", "small", "span", "strong", "sub", "sup", "u", "wbr"}
ATTRS = re.compile(r'\b(placeholder|title|aria-label|alt|value|content|label|data-confirm)\s*=\s*("([^"]*)"|\'([^\']*)\')', re.I)
TAG = re.compile(r"<(/?)([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*>")


def html_strings(src):
    """(line, text, kind) for the Dhivehi in a page or template: runs of text between block tags
    (inline tags such as <b> stay inside, so a sentence stays whole), attribute values, and the
    literals inside <script>. Comments are skipped; Go template actions {{…}} stay in the text."""
    def line_at(pos):
        return src.count("\n", 0, pos) + 1

    blank = lambda m: re.sub(r"[^\n]", " ", m.group(0))  # keep line numbers
    src = re.sub(r"<!--.*?-->", blank, src, flags=re.S)
    for m in re.finditer(r"<script\b[^>]*>(.*?)</script>", src, flags=re.S | re.I):
        base = line_at(m.start(1)) - 1
        for ln, s in js_literals(m.group(1)):
            yield base + ln, s, "script"
    src = re.sub(r"<(script|style)\b[^>]*>.*?</\1>", blank, src, flags=re.S | re.I)

    seg, seg_at = [], None
    pos = 0

    def flush():
        text = unwrap("".join(seg))
        if TH.search(text):
            yield from split_mixed(seg_at, text, "text")

    for m in TAG.finditer(src):
        chunk = src[pos : m.start()]
        if chunk.strip() and seg_at is None:
            seg_at = line_at(pos + len(chunk) - len(chunk.lstrip()))
        seg.append(chunk)
        for a in ATTRS.finditer(m.group(0)):
            v = a.group(3) if a.group(3) is not None else a.group(4)
            if TH.search(v):
                yield from split_mixed(line_at(m.start()), v, "attribute " + a.group(1).lower())
        if m.group(2).lower() in INLINE:
            seg.append(m.group(0))
        else:
            yield from flush()
            seg, seg_at = [], None
        pos = m.end()
    seg.append(src[pos:])
    yield from flush()


def unwrap(text):
    """Drop the tags around a run when what is inside is plain text: "<small>ޓޯކަން</small>"."""
    inner = re.sub(r"^\s*(<[^>]+>\s*)+|(\s*<[^>]+>)+\s*$", "", text)
    if "<" not in inner:
        return inner
    return re.sub(r"^\s*(</[^>]+>\s*)+|(\s*<[^/][^>]*>)+\s*$", "", text)


RUN = re.compile(r"[ހ-޿ﷲ]+(?:[\s،؛؟.,:!()\-/]+[ހ-޿ﷲ]+)*[،؟.:!]?")


def split_mixed(line, text, kind):
    """A run that is mostly English (an English label with its Dhivehi beside it, an English help
    paragraph quoting a Dhivehi word): each Dhivehi run on its own, the whole line as its English."""
    plain = re.sub(r"<[^>]+>|\{\{.*?\}\}", " ", text)
    latin = len(re.findall(r"[A-Za-z]", plain))
    if not latin or latin * 3 < len(LETTERS.findall(plain)):
        yield line, text, kind
        return
    en = norm(RUN.sub(" ", plain)).strip(" /|:")
    if len(en) > 80:  # a paragraph quoting Dhivehi: the runs are examples, perhaps wrong on purpose
        kind += "|example"
    for m in RUN.finditer(plain):
        yield line, m.group(0), kind + "|en=" + en


def json_strings(node, path=()):
    """(path, text) for every string in a JSON value."""
    if isinstance(node, dict):
        for k, v in node.items():
            yield from json_strings(v, path + (str(k),))
    elif isinstance(node, list):
        for i, v in enumerate(node):
            yield from json_strings(v, path + (str(i),))
    elif isinstance(node, str):
        yield ".".join(path), node


def context_for(text, kind=""):
    notes = []
    if kind.startswith("attribute"):
        notes.append(kind.replace("attribute ", "") + " (a tooltip, placeholder or label)")
    if "{{" in text:
        notes.append("contains template code {{…}}: keep it as it is")
    elif "<" in text and ">" in text:
        notes.append("contains HTML: keep the tags as they are")
    if re.search(r"%(\[\d+\]|\d+\$)?[sdvqf]", text):
        notes.append("%s, %d … are filled in by the program: keep each one")
    if re.search(r"\{[a-z_]+\}", text):
        notes.append("{name} parts are filled in by the program: keep each one")
    return "; ".join(notes)


def context_en(text, kind):
    """(context, en) for a string from html_strings."""
    kind, _, en = kind.partition("|en=")
    if kind.endswith("|example"):
        return "a Dhivehi example inside English text: change it only if the example itself is wrong", en
    if en:
        return context_for(text, kind) or "shown beside its English", en
    return context_for(text, kind), ""
