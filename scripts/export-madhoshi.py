"""Export the Dhivehi of Madhoshi (the court's intranet app) in the corpus import format.

    python scripts/export-madhoshi.py <path to the madhoshi repo> > seed/madhoshi.json

Madhoshi writes its Dhivehi inline (Go literals, page templates, document types), so it is a
"text" app (scripts/dvexport.py). Read from the files git tracks, leaving out what is not the app's
own wording: the eForms copies under assets/projects and assets/eforms (they are app fc-eforms),
the eForms test sample, design drafts,
archives, inputs and outputs, docs, tests, textsearch.go (a table of letters for search), and
names of people in the document types (signatories, sample people).
The SMS page (sms_text.go) and the SMS templates carry their English, paired here.
"""
import json, os, re, subprocess, sys
from dvexport import Strings, context_en, context_for, go_literals, html_strings, js_literals, json_strings

R = sys.argv[1]
SKIP = re.compile(
    r"^(archive|inputs|inputs-backup[^/]*|output|dist|artwork|docs|scripts|data|config)/"
    r"|^assets/(projects|drafts|eforms)/"
    r"|_test\.go$|/testdata/|^internal/textsearch/|^internal/eforms/sample\.go$"
)
files = [f for f in subprocess.run(["git", "ls-files"], cwd=R, capture_output=True, text=True, encoding="utf-8").stdout.split("\n") if f and not SKIP.search(f)]
s = Strings()
# Document-type fields that hold a person's name or a made-up example, not wording: never exported
# (no personal data, CLAUDE.md).
PERSON = re.compile(r"(^|\.)(signee|sign_name\w*|sample\w*|name_text)$", re.I)


def read(f):
    try:
        return open(os.path.join(R, f), encoding="utf-8").read()
    except (UnicodeDecodeError, FileNotFoundError):
        return ""


def group_of(f):
    parts = f.split("/")
    name = os.path.splitext(parts[-1])[0]
    if f.startswith("assets/views/"):
        return "page: " + name
    if f.startswith("assets/help/"):
        return "help: " + name
    if f.startswith("assets/doctypes/"):
        return "document: " + parts[2]
    if f.endswith(".go"):
        return "ui: " + parts[-2]
    return "ui: " + name


# The SMS page: smsEN and smsDV are the same struct, field by field.
def struct_fields(src, var):
    m = re.search(r"var " + var + r" = smsText\{(.*?)\n\}", src, re.S)
    out = {}
    if m:
        base = src.count("\n", 0, m.start(1)) + 1
        lit = r'(?:"(?:[^"\\]|\\.)*"|`[^`]*`)'
        field = re.compile(r"(\w+):\s*(" + lit + r"(?:\s*\+\s*" + lit + r")*)")
        for ln, line in enumerate(m.group(1).split("\n")):
            for f in field.finditer(line):  # a line may set several fields
                out[f.group(1)] = (base + ln, "".join(t for _, t in go_literals(f.group(2))))
    return out


SMS = "internal/httpserver/sms_text.go"
sms_en = {}
if SMS in files:
    src = read(SMS)
    sms_en = {k: v for k, (_, v) in struct_fields(src, "smsEN").items()}
    for field, (ln, dv) in struct_fields(src, "smsDV").items():
        s.add(dv, f"sms_text.go:{ln} {field}", "sms page", context_for(dv), sms_en.get(field, ""))

# SMS templates: {Key: "otp", Lang: "dv", Text: "…"} beside the "en" one.
TPL = "internal/store/smstemplates.go"
if TPL in files:
    src = read(TPL)
    rows = [(src.count("\n", 0, m.start()) + 1, m.group(1), m.group(2), m.group(3)) for m in re.finditer(r'Key:\s*"([^"]+)",\s*Lang:\s*"(\w+)",\s*Text:\s*"((?:[^"\\]|\\.)*)"', src)]
    en = {k: t for _, k, lang, t in rows if lang == "en"}
    for ln, k, lang, t in rows:
        if lang == "dv":
            s.add(t, f"smstemplates.go:{ln} {k}", "sms templates", context_for(t) or f"SMS template \"{k}\"", en.get(k, ""))

for f in files:
    if f in (SMS, TPL):
        continue
    src = read(f)
    if not src or not re.search("[ހ-޿]", src):
        continue
    base, g = os.path.basename(f), group_of(f)
    if f.endswith(".go"):
        for ln, t in go_literals(src):
            s.add(t, f"{f}:{ln}", g, context_for(t))
    elif f.endswith((".html", ".tmpl", ".gohtml")):
        for ln, t, kind in html_strings(src):
            s.add(t, f"{f}:{ln}", g, *context_en(t, kind))
    elif f.endswith(".js"):
        for ln, t in js_literals(src):
            s.add(t, f"{f}:{ln}", g, context_for(t))
    elif f.endswith(".json"):
        try:
            doc = json.loads(src)
        except ValueError:
            continue
        for path, t in json_strings(doc):
            if PERSON.search(path):
                continue
            s.add(t, f"{f}:{path}", g, context_for(t))

s.write("madhoshi", "Madhoshi (court intranet)")
