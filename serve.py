"""Local web server for the game. Usage: python serve.py [port] [--open]"""
import sys
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")  # always pick up edits
        super().end_headers()

    def log_message(self, *args):
        pass


args = [a for a in sys.argv[1:] if not a.startswith("--")]
port = int(args[0]) if args else 8123
url = f"http://localhost:{port}"
try:
    server = ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, directory=Path(__file__).parent))
except OSError:
    sys.exit(f"Port {port} is busy. The game may already be running at {url}")
print(f"Dead Even is running at {url}  (Ctrl+C to stop)")
if "--open" in sys.argv:
    webbrowser.open(url)
try:
    server.serve_forever()
except KeyboardInterrupt:
    pass
