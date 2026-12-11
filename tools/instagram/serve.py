"""Serve the built app and optional authorised Instagram importer on loopback."""
import argparse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
import os
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
from threading import Lock
from urllib.parse import urlsplit

from reel_import import Graph, Rejected, fetch, shortcode

ROUTE = "/api/instagram-reel"
MAX_REQUEST = 5000
def handler(root, origin, client, downloader=fetch):
    host = urlsplit(origin).netloc
    work = Lock()
    class Handler(SimpleHTTPRequestHandler):
        def log_message(self,*args):
            pass
        def setup(self):
            super().setup()
            self.connection.settimeout(15)
        def end_headers(self):
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            super().end_headers()
        def reply(self,status,data):
            payload=json.dumps(data).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type","application/json")
            self.send_header("Cache-Control","no-store")
            self.send_header("Content-Length",str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
        def allowed_host(self):
            return self.headers.get_all("Host")==[host]
        def do_GET(self):
            if not self.allowed_host():return self.reply(403,{"error":"Use the printed loopback address."})
            if self.path==ROUTE:return self.reply(200,{"available":client is not None})
            super().do_GET()
        def do_HEAD(self):
            if not self.allowed_host():
                self.send_error(403);return
            super().do_HEAD()
        def translate_path(self,path):
            bound=Path(super().translate_path(path)).resolve()
            if not bound.is_relative_to(root) or any(p.startswith(".") for p in bound.relative_to(root).parts):
                return str(root/"__missing__")
            return str(bound)
        def __init__(self,*args,**kwargs):
            super().__init__(*args,directory=str(root),**kwargs)
        def list_directory(self,path):
            self.send_error(404)
            return None
        def do_POST(self):
            if self.path!=ROUTE:return self.reply(404,{"error":"Unknown action."})
            if not self.allowed_host() or self.headers.get_all("Origin")!=[origin] or self.headers.get("X-PitchCut-Local-Import")!="1":
                return self.reply(403,{"error":"Reopen PitchCut at its printed local address."})
            if client is None:return self.reply(503,{"error":"Configure your own authorised Instagram account first."})
            if self.headers.get_content_type()!="application/json" or self.headers.get("Transfer-Encoding"):
                return self.reply(400,{"error":"Invalid request."})
            try:
                lengths=self.headers.get_all("Content-Length",[])
                if len(lengths)!=1:raise ValueError()
                count=int(lengths[0])
                if not 1<=count<=MAX_REQUEST:raise ValueError()
                data=json.loads(self.rfile.read(count))
                if not isinstance(data,dict) or set(data)!={"url","rights"} or data["rights"] is not True:raise ValueError()
                code=shortcode(data["url"])
            except (ValueError,UnicodeError,Rejected,TimeoutError):
                return self.reply(400,{"error":"Paste a Reel link you own or have permission to use."})
            if not work.acquire(blocking=False):return self.reply(429,{"error":"One Instagram download is already running."})
            try:
                with TemporaryDirectory(prefix="pitchcut-reel-") as stage:
                    dest=Path(stage)/"reel.mp4"
                    try:receipt=downloader(client,data["url"],dest)
                    except Rejected as e:
                        reason=str(e)
                        unavailable=reason in {"reel_not_in_authorized_account","meta_did_not_return_download","account_search_limit_reached"}
                        message=("Instagram did not provide a downloadable copy from your connected account." if unavailable
                                 else "Could not download this Reel. Check your Instagram grant and try again.")
                        return self.reply(422 if unavailable else 502,{"error":message})
                    except OSError:
                        return self.reply(502,{"error":"Could not save the temporary download."})
                    self.send_response(200)
                    self.send_header("Content-Type","video/mp4")
                    self.send_header("Content-Length",str(receipt["bytes"]))
                    self.send_header("Cache-Control","no-store")
                    self.send_header("Content-Disposition",f'attachment; filename="instagram-{code}.mp4"')
                    self.end_headers()
                    try:
                        with dest.open("rb") as f:shutil.copyfileobj(f,self.wfile,256*1024)
                    except (BrokenPipeError,ConnectionResetError,TimeoutError):pass
            finally:work.release()
    return Handler

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port",type=int,default=4173)
    args=parser.parse_args()
    if not 1024<=args.port<=65535:parser.error("Choose a local port in 1024–65535.")
    dist=Path(__file__).resolve().parents[2]/"dist"
    if not (dist/"index.html").is_file():parser.error("Build the editor with npm run build first.")
    account=os.environ.get("PITCHCUT_IG_ACCOUNT","");token=os.environ.get("PITCHCUT_IG_TOKEN","")
    client=None
    if account or token:
        try:client=Graph(account,token)
        except Rejected:parser.error("Provide a valid account ID and your own Meta access token.")
    origin=f"http://127.0.0.1:{args.port}"
    mimetypes.add_type("application/wasm",".wasm")
    print(f"Open {origin}. Instagram downloads: {'configured' if client else 'not configured'}.")
    with ThreadingHTTPServer(("127.0.0.1",args.port),handler(dist.resolve(),origin,client)) as server:
        try:server.serve_forever()
        except KeyboardInterrupt:pass

if __name__=="__main__":main()
