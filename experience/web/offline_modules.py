"""Lossless transport for an import map in a public self-contained HTML. No runtime requests."""
from base64 import b64decode
from html import escape
import re

def portable_importmap(modules):
    # Non-executable script data blocks preserve module bytes without base64 expansion.
    # A future source containing HTML parser delimiters stays an ordinary base64 data URI.
    blocks=[]
    for key,url in modules.items():
        code=b64decode(url.split(',',1)[1],validate=True).decode('utf-8')
        unsafe=re.search(r'</?script|<!--|[\r\x00]',code,re.I) is not None
        attr=' data-uri' if unsafe else ''
        blocks.append('<script type="x/tidal" data-m="'+escape(key,quote=True)+'"'+attr+'>'+(url if unsafe else code)+'</script>')
    return ''.join(blocks)+'''<script>(()=>{const imports=Object.create(null);
for(const el of document.querySelectorAll('script[type="x/tidal"]')){
 const src=el.textContent;
 // A short module URL avoids an extra multi-megabyte URL parse at startup.
 imports[el.dataset.m]=el.hasAttribute('data-uri')?src:
   typeof URL.createObjectURL==="function"?URL.createObjectURL(new Blob([src],{type:"text/javascript"})):
   "data:text/javascript;charset=utf-8,"+encodeURIComponent(src);
 el.remove();
}
const map=document.createElement("script");map.type="importmap";map.textContent=JSON.stringify({imports});document.currentScript.after(map);
})()</script>'''
