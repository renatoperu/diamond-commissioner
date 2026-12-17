"""Bundle src/ into one self-contained page: docs/diamond-commissioner.html (+ a copy as docs/index.html for GitHub Pages)."""
import pathlib
root = pathlib.Path(__file__).resolve().parent
src, dist = root / 'src', root / 'docs'
head = (src / 'ui_head.html').read_text()
body = '''
<header class="top">
  <div class="wrap">
    <div class="bar">
      <div class="brand">Diamond Commissioner<small id="brand-sub"></small></div>
      <div class="status" id="status" aria-live="polite"></div>
    </div>
    <nav class="tabs" id="tabs" role="tablist" aria-label="League sections"></nav>
  </div>
</header>
<div class="wrap"><main id="main"></main></div>
'''
js = ''.join((src / f).read_text() + '\n' for f in ['engine_core.js', 'engine_league.js', 'ui_core.js', 'ui_settings.js', 'ui_league.js'])
js = js.replace('</script', '<\\/script')
page_body = body + '<script>\n' + js + '\nboot();\n</script>\n'
dist.mkdir(exist_ok=True)
# 1) fragment for Claude artifacts (the platform adds the document skeleton)
(dist / 'diamond-commissioner.html').write_text(head + page_body)
# 2) complete document for GitHub Pages or any static host
(dist / 'index.html').write_text('<!doctype html>\n<html lang="en"><head><meta charset="utf-8">'
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n'
    + head + '</head><body>' + page_body + '</body></html>\n')
print('built', len(head + page_body), 'bytes')
