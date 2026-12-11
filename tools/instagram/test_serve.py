import http.client
import json
from pathlib import Path
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from serve import handler, ROUTE

class LocalTest(unittest.TestCase):
    def test_download_and_origin(self):
        saved=b"\x00\x00\x00\x18ftypisom"+b"x"*32
        calls=[]
        def retrieve(client,url,path):
            calls.append(url)
            path.write_bytes(saved)
            return {"bytes":len(saved)}
        with tempfile.TemporaryDirectory() as d:
            root=Path(d).resolve()
            (root/"index.html").write_text("<h1>Fixture</h1>")
            server=ThreadingHTTPServer(("127.0.0.1",0),handler(root,"http://127.0.0.1:4173",object(),retrieve))
            thread=threading.Thread(target=server.serve_forever,daemon=True)
            thread.start()
            conn=http.client.HTTPConnection("127.0.0.1",server.server_port,timeout=4)
            def req(method,path,host="127.0.0.1:4173",origin="http://127.0.0.1:4173",rights=True):
                body=None if method=="GET" else json.dumps({"url":"https://www.instagram.com/reel/EXAMPLE_Reel/","rights":rights})
                conn.request(method,path,body,{"Host":host,"Origin":origin,"Content-Type":"application/json","X-PitchCut-Local-Import":"1"})
                r=conn.getresponse()
                return r.status,r.read()
            try:
                self.assertEqual(req("GET","/"),(200,b"<h1>Fixture</h1>"))
                self.assertEqual(req("GET",ROUTE,host="elsewhere.invalid")[0],403)
                self.assertEqual(req("POST",ROUTE,origin="http://elsewhere.invalid")[0],403)
                self.assertEqual(req("POST",ROUTE,rights=False)[0],400)
                self.assertEqual(req("POST",ROUTE),(200,saved))
                self.assertEqual(len(calls),1)
            finally:
                conn.close()
                server.shutdown()
                server.server_close()
                thread.join()
