# Runs mLoop Blocks on this computer / corre mLoop Blocks en tu computadora:  python serve-blocks.py
import http.server, os, webbrowser

os.chdir(os.path.dirname(os.path.abspath(__file__)))

class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".wasm": "application/wasm"}
    def end_headers(self):  # the simulator needs shared memory
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "credentialless")
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

server = http.server.ThreadingHTTPServer(("127.0.0.1", 8766), Handler)
webbrowser.open("http://127.0.0.1:8766/blocks/")
server.serve_forever()
