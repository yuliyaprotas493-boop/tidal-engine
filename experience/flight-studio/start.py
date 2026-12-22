import webbrowser
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

here = Path(__file__).resolve().parent
shared = (here.parent / "atlas/web").is_dir() and here.name=="flight-studio"
handler = partial(
    SimpleHTTPRequestHandler, directory=str(here.parent if shared else here)
)
with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
    url = f"http://127.0.0.1:{server.server_port}/"
    if shared: url+="flight-studio/"
    print(url, flush=True)
    webbrowser.open(url)
    server.serve_forever()
