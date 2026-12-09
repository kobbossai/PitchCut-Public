from pathlib import Path
from urllib.request import urlopen
import json,hashlib,sys,concurrent.futures
root=Path(__file__).resolve().parent
rev='79fb389fc764e7c395bd330e9531d9d32ada7049'
repo='Xenova/whisper-tiny.en';url='https://huggingface.co'
files=['config.json','generation_config.json','tokenizer.json','tokenizer_config.json','preprocessor_config.json','onnx/encoder_model_quantized.onnx','onnx/decoder_model_merged_quantized.onnx']
out=Path(sys.argv[1]).resolve() if len(sys.argv)==2 else root/'public/models'/repo
desired={}
for prefix in ['', '/onnx']:
 with urlopen(f'{url}/api/models/{repo}/tree/{rev}{prefix}',timeout=25) as r:
  for row in json.load(r):
   if row.get('path') in files:desired[row['path']]=row
assert set(files)==set(desired)
def fetch(rel):
 row=desired[rel];p=out/rel;p.parent.mkdir(parents=True,exist_ok=True)
 def verified(data):
  lfs=row.get('lfs')
  if len(data)!=row['size']:return False
  if lfs:return hashlib.sha256(data).hexdigest()==lfs['oid']
  return hashlib.sha1(f'blob {len(data)}\0'.encode()+data).hexdigest()==row['oid']
 if p.is_file() and verified(p.read_bytes()):return
 with urlopen(f'{url}/{repo}/resolve/{rev}/{rel}',timeout=100) as r:data=r.read(row['size']+1)
 if not verified(data):raise RuntimeError('Hash mismatch '+rel)
 tmp=p.with_name(p.name+'.download');tmp.write_bytes(data);tmp.replace(p)
 print('Verified',rel,len(data),hashlib.sha256(data).hexdigest(),flush=True)
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:list(ex.map(fetch,files))
print('Opt-in local model installed. No user media used or sent.')
