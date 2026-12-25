import io
p = '/downloads/smartrescafe/app/renderer/js/app.js'
s = io.open(p, encoding='utf-8').read()
old = """<span style="font-size:12px;color:${data.ok ? '#0F5C3A' : '#D8232B'}">${data.ok ? 'متوصل' : esc(data.error || 'مش متوصل')}</span>"""
new = """<span style="font-size:12px;color:${data.ok ? '#0F5C3A' : '#D8232B'}" title="${esc(data.error || '')}">${data.ok ? 'متوصل' : 'مش متوصل'}</span>"""
assert old in s, 'status span not found'
s = s.replace(old, new, 1)
io.open(p, 'w', encoding='utf-8').write(s)
print('status text simplified')
