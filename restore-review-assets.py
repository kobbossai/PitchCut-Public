from pathlib import Path
import hashlib,json,urllib.request
root=Path(__file__).resolve().parent
for rel,spec in json.loads((root/'vendor-assets.json').read_text()).items():
 if 'dependency' in spec:data=(root/spec['dependency']).read_bytes()
 else:
  with urllib.request.urlopen(spec['url'],timeout=120) as response:data=response.read(spec['bytes']+1)
 if len(data)!=spec['bytes'] or hashlib.sha256(data).hexdigest()!=spec['sha256']:raise SystemExit('Unverified artifact: '+rel)
 if rel.endswith('/pitchcut-cutout-v1.js'):
  start=data.index(b'this.o.send({url:"https://odml.pa.googleapis.com/v1/log"')
  end=data.index(b'})}}};class Rh',start)+2
  data=data[:start]+b't?.()'+data[end:]
  if hashlib.sha256(data).hexdigest()!='02b73344821e5ca56f83955617590e7a4cc0a2d2dc6a15c22a0c3e0ef3cba7bf':raise SystemExit('Unexpected telemetry patch fingerprint')
 target=root/rel;target.parent.mkdir(parents=True,exist_ok=True);tmp=target.with_name(target.name+'.part');tmp.write_bytes(data);tmp.replace(target)
 print('Verified',rel)
