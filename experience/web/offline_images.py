"""Keep the four verified public map encodings in-process for a multi-site pack audit."""
from base64 import b64encode
from functools import lru_cache
from io import BytesIO


def public_map_uri(path):
    st=path.stat()
    return _encode(path,st.st_size,st.st_mtime_ns)


@lru_cache(maxsize=4)
def _encode(path,size,mtime_ns):
    from PIL import Image
    with Image.open(path) as src:
        im=src.convert('RGBA');out=BytesIO();im.save(out,format='WEBP',lossless=True,method=4,exact=True)
        raw=out.getvalue()
        if len(raw)>=size:
            kind='png';raw=path.read_bytes()
        else:
            kind='webp'
            with Image.open(BytesIO(raw)) as decoded:
                if decoded.convert('RGBA').tobytes()!=im.tobytes():raise ValueError('map pixel difference: '+path.stem)
    return 'data:image/'+kind+';base64,'+b64encode(raw).decode('ascii')


def site_photo(web,site,public):
    # Never read local input or a coordinate-derived filename from the player.
    if not public or site not in ('riisa','koeru'):return None
    data=(web/'cartography'/'topo'/(site+'.webp')).read_bytes()
    return {'site':site,'webp':b64encode(data).decode('ascii')}

def site_land_material(web, site, public):
    # Select one previously published fixed teaching site. No private file, URL or GPS lookup.
    if not public or site not in ('riisa','koeru'):return None
    data=(web/'cartography'/'topo'/(site+'-land.webp')).read_bytes()
    return {'site':site,'webp':b64encode(data).decode('ascii')}
