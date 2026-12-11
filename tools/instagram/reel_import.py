"""Local PitchCut Instagram downloader. Official account media -> byte-preserving download."""
import argparse
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, ProxyHandler, Request

POST = re.compile(r"/(?:reel|reels|p)/([A-Za-z0-9_-]{5,40})/?", re.ASCII)
ID = re.compile(r"[0-9]{1,40}", re.ASCII)
VERSION = re.compile(r"v[0-9]{1,3}\.[0-9]{1,2}", re.ASCII)
FIELDS = "id,permalink,media_type,media_product_type,media_url"
MAX_BYTES = 160 * 1024 * 1024
MAX_JSON = 2 * 1024 * 1024

class Rejected(Exception):
    """Messages intentionally contain no input URLs, tokens or remote content."""

def shortcode(link):
    if not isinstance(link, str) or len(link)>4096 or any(ord(c)<33 or ord(c)>126 for c in link):
        raise Rejected("invalid_reel_link")
    try:
        u = urlsplit(link)
    except ValueError:
        raise Rejected("invalid_reel_link") from None
    m = POST.fullmatch(u.path)
    if u.scheme!="https" or u.netloc not in ("www.instagram.com","instagram.com") or not m:
        raise Rejected("invalid_reel_link")
    return m[1]

def validate_cdn(url):
    if not isinstance(url,str) or not url or len(url)>8192 or any(ord(c)<33 or ord(c)>126 for c in url):
        raise Rejected("invalid_cdn_url")
    try:
        u=urlsplit(url)
        host=u.hostname or ""
    except ValueError:
        raise Rejected("invalid_cdn_url") from None
    suffixes=("cdninstagram.com","fbcdn.net")
    if (u.scheme!="https" or u.netloc!=host or u.fragment or not u.path.startswith("/")
            or not re.fullmatch(r"[a-z0-9-]+(?:\.[a-z0-9-]+)+",host)
            or not any(host==s or host.endswith("."+s) for s in suffixes)):
        raise Rejected("invalid_cdn_url")

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        raise Rejected("redirect_refused")

def transport(request,timeout):
    # The account token is sent only to the configured, official Graph host.
    return build_opener(ProxyHandler({}),NoRedirect()).open(request,timeout=timeout)

class Graph:
    def __init__(self,account_id,token,*,host="graph.facebook.com",version="v27.0",opener=transport):
        if (host!="graph.facebook.com" or not isinstance(version,str)
            or not VERSION.fullmatch(version) or not isinstance(account_id,str) or not ID.fullmatch(account_id)
            or not isinstance(token,str) or not token or len(token)>8192
            or not re.fullmatch(r"[\x21-\x7e]+",token)):
            raise Rejected("invalid_account_binding")
        self.account_id,self.token,self.host,self.version,self.opener=account_id,token,host,version,opener
    def page(self,after,deadline):
        params={"fields":FIELDS,"limit":"50"}
        if after is not None:
            params["after"]=after
        req=Request(f"https://{self.host}/{self.version}/{self.account_id}/media?"+urlencode(params),
                    headers={"Accept":"application/json","Authorization":"Bearer "+self.token})
        with opening(self.opener,req,deadline,"graph") as response:
            read=getattr(response,"read1",response.read)
            chunks=bytearray()
            while True:
                remaining(deadline)
                chunk=read(min(65536, MAX_JSON+1-len(chunks)))
                if not chunk: break
                chunks.extend(chunk)
                if len(chunks)>MAX_JSON: raise Rejected("invalid_graph_response")
        try:
            body=json.loads(chunks)
        except (ValueError,UnicodeError):
            raise Rejected("invalid_graph_response") from None
        if not isinstance(body,dict) or not isinstance(body.get("data"),list):
            raise Rejected("invalid_graph_response")
        return body
    def resolve(self,link,deadline,max_pages=8):
        wanted=shortcode(link)
        after=None
        seen=set()
        for _ in range(max_pages):
            page=self.page(after,deadline)
            for row in page["data"]:
                if not isinstance(row,dict): continue
                try:
                    found=shortcode(row.get("permalink"))
                except Rejected:
                    continue
                if found!=wanted: continue
                if row.get("media_type")!="VIDEO" or row.get("media_product_type")!="REELS":
                    raise Rejected("not_a_reel")
                url=row.get("media_url")
                if not url: raise Rejected("meta_did_not_return_download")
                validate_cdn(url)
                return url
            paging=page.get("paging")
            if not isinstance(paging,dict) or not paging.get("next"):
                raise Rejected("reel_not_in_authorized_account")
            cursors=paging.get("cursors")
            after=cursors.get("after") if isinstance(cursors,dict) else None
            if not isinstance(after,str) or not 1<=len(after)<=2048 or after in seen:
                raise Rejected("invalid_graph_pagination")
            seen.add(after)
        raise Rejected("account_search_limit_reached")

def remaining(deadline):
    value=deadline-time.monotonic()
    if value<=0: raise Rejected("deadline_exceeded")
    return min(value,12)

from contextlib import contextmanager
@contextmanager
def opening(opener,request,deadline,step):
    try:
        with opener(request,remaining(deadline)) as response:
            if getattr(response,"status",200)!=200: raise Rejected(step+"_unexpected_status")
            yield response
    except HTTPError as e:
        code=e.code
        e.close()
        if code in (401,403,404,429):
            raise Rejected(f"{step}_http_{code}") from None
        raise Rejected(step+"_http_error") from None
    except (URLError, TimeoutError, http.client.HTTPException, ConnectionError):
        raise Rejected(step+"_transport_failed") from None

def copy_original(url,destination,deadline,*,opener=transport,max_bytes=MAX_BYTES):
    validate_cdn(url)
    if destination.suffix.lower()!=".mp4": raise Rejected("mp4_destination_required")
    if destination.exists(): raise Rejected("destination_already_exists")
    req=Request(url,headers={"Accept":"video/mp4,application/octet-stream","Accept-Encoding":"identity"})
    temporary=None
    start=time.monotonic()
    with opening(opener,req,deadline,"media") as response:
        if response.headers.get_content_type().lower() not in {"video/mp4","application/octet-stream"}:
            raise Rejected("unexpected_media_content_type")
        if response.headers.get("Content-Encoding","identity").lower()!="identity":
            raise Rejected("unexpected_media_encoding")
        size=response.headers.get("Content-Length")
        if size is not None and (not re.fullmatch(r"[0-9]{1,12}",size) or not 16<=int(size)<=max_bytes):
            raise Rejected("invalid_media_size")
        try:
            read=getattr(response,"read1",response.read)
            first=b""
            while len(first)<16:
                remaining(deadline)
                chunk=read(16-len(first))
                if not chunk: break
                first+=chunk
            first_sample=time.monotonic()
            if len(first)!=16 or first[4:8]!=b"ftyp": raise Rejected("not_an_mp4")
            with tempfile.NamedTemporaryFile(dir=destination.parent,prefix=".reel-",delete=False) as f:
                temporary=Path(f.name)
                f.write(first)
                seen=len(first)
                digest=hashlib.sha256(first)
                while True:
                    remaining(deadline)
                    chunk=read(256*1024)
                    if not chunk: break
                    seen+=len(chunk)
                    if seen>max_bytes: raise Rejected("media_too_large")
                    f.write(chunk)
                    digest.update(chunk)
            if size is not None and seen!=int(size): raise Rejected("truncated_media")
            try:
                os.link(temporary,destination)
            except FileExistsError:
                raise Rejected("destination_already_exists") from None
            return {"bytes":seen,"sha256":digest.hexdigest(),"media_seconds":round(time.monotonic()-start,3),
                    "first_bytes_seconds":round(first_sample-start,3)}
        finally:
            if temporary is not None: temporary.unlink(missing_ok=True)

def fetch(client,link,destination,*,deadline_seconds=75,opener=transport):
    start=time.monotonic()
    deadline=start+deadline_seconds
    url=client.resolve(link,deadline)
    resolved=time.monotonic()
    receipt=copy_original(url,destination,deadline,opener=opener)
    return dict(receipt,resolution_seconds=round(resolved-start,3),elapsed_seconds=round(time.monotonic()-start,3))

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reel")
    parser.add_argument("destination",type=Path)
    parser.add_argument("--confirm-rights", action="store_true",required=True)
    args=parser.parse_args()
    try:
        config=Graph(os.environ.get("PITCHCUT_IG_ACCOUNT",""),os.environ.get("PITCHCUT_IG_TOKEN",""),
                     host=os.environ.get("PITCHCUT_IG_GRAPH","graph.facebook.com"))
        print(json.dumps(fetch(config,args.reel,args.destination)))
    except Rejected as e:
        print(json.dumps({"error":str(e)}),file=sys.stderr); return 1
    except OSError:
        print('{"error":"local_io_failed"}',file=sys.stderr); return 1
    return 0

if __name__=="__main__":
    raise SystemExit(main())
