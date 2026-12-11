"""Serves /app/<scenario>/ as either pages/<scenario>/before.html or after.html.
The same URL serves both versions (like a real app between releases);
GET /phase/before or /phase/after switches the version."""
import http.server, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); PHASE = {"v": "before"}
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        p = self.path.split("?")[0].strip("/").split("/")
        if p[0] == "phase" and len(p) == 2 and p[1] in ("before", "after"):
            PHASE["v"] = p[1]; body = p[1].encode(); ctype = "text/plain"
        elif p[0] == "app" and len(p) >= 2 and os.path.isdir(os.path.join(HERE, "pages", p[1])):
            body = open(os.path.join(HERE, "pages", p[1], PHASE["v"] + ".html"), "rb").read(); ctype = "text/html"
        else:
            self.send_response(404); self.end_headers(); return
        self.send_response(200); self.send_header("Content-Type", ctype); self.send_header("Cache-Control", "no-store")
        self.end_headers(); self.wfile.write(body)
http.server.ThreadingHTTPServer(("0.0.0.0", int(sys.argv[1]) if len(sys.argv) > 1 else 8099), H).serve_forever()
