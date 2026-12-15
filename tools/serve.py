"""Local dev server for galli: serves public/ and tells the browser to re-check files on every load,
so edits (e.g. to config.js) show up on a normal reload.  Usage: python3 tools/serve.py [port]"""
import http.server, os, sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 5180
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public')

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

http.server.ThreadingHTTPServer.allow_reuse_address = True
print(f'galli running at http://localhost:{PORT}')
http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()
