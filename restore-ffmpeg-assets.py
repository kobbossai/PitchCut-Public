from pathlib import Path
import hashlib,shutil
root=Path(__file__).resolve().parent
src=root/'node_modules/@ffmpeg/core/dist/esm'
out=root/'public/assets'
out.mkdir(parents=True,exist_ok=True)
assets={'js':'67a48f11645f85439f3fde4f2119042c16b374b910206b7a7a24f342e28dcae3','wasm':'9f57947a5bd530d8f00c5b3f2cb2a3492faa7e5d823315342d6a8656d0a6b7b7'}
for name,sha in assets.items():
 p=src/f'ffmpeg-core.{name}'
 if hashlib.sha256(p.read_bytes()).hexdigest()!=sha:raise SystemExit('Pinned FFmpeg asset hash mismatch: '+name)
 shutil.copyfile(p,out/f'web-ffmpeg-core.{name}')
print('Restored pinned local FFmpeg assets; do not redistribute generated vendor binaries before rights review.')
