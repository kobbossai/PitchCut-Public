import io, json, tempfile, time, unittest
from email.message import Message
from pathlib import Path
from reel_import import Graph, Rejected, fetch, shortcode, copy_original
REEL="https://www.instagram.com/reel/EXAMPLE_Reel/"
CDN="https://media.cdninstagram.com/video.mp4?test=1"
MP4=b"\x00\x00\x00\x18ftypisom"+b"\x00"*955
def row(**updates):
    data=dict(id="456",permalink=REEL,media_type="VIDEO",media_product_type="REELS",media_url=CDN)
    data.update(updates); return data
class Reply(io.BytesIO):
    def __init__(self,b,typ,**extensions):
        super().__init__(b)
        self.status=200
        self.headers=Message()
        self.headers["Content-Type"]=typ
        for k,v in extensions.items():self.headers[k.replace("_","-")]=str(v)
def reply_graph(**value):return Reply(json.dumps(value).encode(),"application/json")
class Tests(unittest.TestCase):
    def test_exact_bytes_and_no_token_to_cdn(self):
        def graph(req,_):
            self.assertEqual(req.get_header("Authorization"),"Bearer test")
            return reply_graph(data=[row()])
        def media(req,_):
            self.assertEqual(req.full_url,CDN)
            self.assertIsNone(req.get_header("Authorization"))
            return Reply(MP4,"video/mp4",Content_Length=len(MP4))
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"test.mp4"
            receipt=fetch(Graph("1","test",opener=graph),REEL+"?track=1",p,opener=media)
            self.assertEqual(p.read_bytes(),MP4)
            self.assertEqual(receipt["bytes"],len(MP4))
            with self.assertRaisesRegex(Rejected,"destination_already_exists"):
                fetch(Graph("1","test",opener=graph),REEL,p,opener=media)
    def test_cursor_does_not_follow_next_to_other_domains(self):
        calls=[]
        def graph(req,_):
            calls.append(req.full_url)
            return (reply_graph(data=[], paging={"next":"https://example.invalid","cursors":{"after":"ok"}})
                    if len(calls)==1 else reply_graph(data=[row()]))
        self.assertEqual(Graph("1","test",opener=graph).resolve(REEL,time.monotonic()+2),CDN)
        self.assertTrue(all(u.startswith("https://graph.facebook.com/") for u in calls))
        self.assertIn("after=ok",calls[1])
    def test_withheld_not_fetched(self):
        for items,error in [( [row(media_url=None)],"meta_did_not_return_download"),
                            ([row(media_product_type="FEED")],"not_a_reel"),
                            ([row(permalink=REEL.replace("EXAMPLE_Reel","OTHER_Reel"))],"reel_not_in_authorized_account")]:
            with self.subTest(error=error), self.assertRaisesRegex(Rejected,error):
                Graph("1","test",opener=lambda *_:reply_graph(data=items)).resolve(REEL,time.monotonic()+2)
    def test_invalid_sources(self):
        for url in [REEL.replace("www.instagram","www.instagram.evil"),REEL.replace("https","http"),REEL.replace("www.","token@"),"https://127.0.0.1/reel/EXAMPLE_Reel/"]:
            with self.subTest(url=url),self.assertRaises(Rejected):shortcode(url)
        for dst in ["https://cdninstagram.com.evil/video.mp4","https://127.0.0.1/test.mp4","https://cdninstagram.com:22/a","https://a.fbcdn.net@else.invalid/file"]:
            with self.subTest(url=dst), self.assertRaisesRegex(Rejected,"invalid_cdn_url"):
                Graph("1","test",opener=lambda *_:reply_graph(data=[row(media_url=dst)])).resolve(REEL,time.monotonic()+2)
    def test_bad_and_truncated_payload_never_saved(self):
        for reply in [lambda:Reply(b"<html>blocked</html>","text/html"), lambda:Reply(MP4,"video/mp4",Content_Length=len(MP4)+5),
                     lambda:Reply(b"not an mp4 container at all","video/mp4")]:
            with self.subTest(reply=reply),tempfile.TemporaryDirectory() as d:
                with self.assertRaises(Rejected):copy_original(CDN,Path(d)/"test.mp4",time.monotonic()+2,opener=lambda *_:reply())
                self.assertEqual(list(Path(d).iterdir()),[])
    def test_size_limit_without_content_length(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaisesRegex(Rejected,"media_too_large"):
                copy_original(CDN,Path(d)/"test.mp4",time.monotonic()+2,opener=lambda *_:Reply(MP4,"video/mp4"),max_bytes=50)
            self.assertEqual(list(Path(d).iterdir()),[])
if __name__=="__main__":unittest.main()
