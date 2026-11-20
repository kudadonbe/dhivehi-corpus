"""Export the Dhivehi of the Family Court website's own theme in the corpus import format.

    python scripts/export-fc-website.py <path to an fc-website checkout, branch minimal> > seed/fc-website.json

Only the court-authored child theme (wp-content/themes/thegem-elementor-child). The eForms plugin is
its own app (export-fc-eforms.py), and the pages' content lives in WordPress's database: articles,
not labels. A literal that is compared with what WordPress holds (a menu title, say) is left out:
correcting it here would break the match.
"""
import glob, os, re, sys
from dvexport import Strings, context_en, context_for, html_strings, php_literals

R = sys.argv[1]
THEME = os.path.join(R, "wp-content", "themes", "thegem-elementor-child")
s = Strings()

for f in sorted(glob.glob(os.path.join(THEME, "**", "*.php"), recursive=True)):
    rel = os.path.relpath(f, THEME).replace(os.sep, "/")
    # HTML comments hold switched-off code: blank them, keeping line numbers.
    src = re.sub(r"<!--.*?-->", lambda m: re.sub(r"[^\n]", " ", m.group(0)), open(f, encoding="utf-8").read(), flags=re.S)
    lines = src.split("\n")
    group = "theme: " + os.path.splitext(rel)[0]
    # PHP literals, outside comments; leave out the ones compared with stored values.
    for ln, t in php_literals(src):
        if re.search(r"===?\s*['\"]" , lines[ln - 1]) and t in lines[ln - 1].split("==")[-1]:
            continue
        s.add(t, f"{rel}:{ln}", group, context_for(t))
    # Markup outside <?php ?>: blank the PHP (keeping line numbers), read the rest as HTML.
    markup = re.sub(r"<\?php.*?(\?>|\Z)", lambda m: re.sub(r"[^\n]", " ", m.group(0)), src, flags=re.S)
    for ln, t, kind in html_strings(markup):
        s.add(t, f"{rel}:{ln}", group, *context_en(t, kind))

s.write("fc-website", "Family Court website (theme)")
