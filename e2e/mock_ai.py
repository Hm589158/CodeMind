# Minimal mock of the Anthropic Messages API used by the full-stack UI test.
import json
from http.server import BaseHTTPRequestHandler, HTTPServer
class H(BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['content-length'])))
        text = 'This code computes the price with tax.\n\n```javascript\nconsole.log("improved");\n```'
        out = json.dumps({'content': [{'type': 'text', 'text': text}]}).encode()
        self.send_response(200); self.send_header('content-type', 'application/json'); self.end_headers(); self.wfile.write(out)
    def log_message(self, *a): pass
HTTPServer(('127.0.0.1', 9911), H).serve_forever()
