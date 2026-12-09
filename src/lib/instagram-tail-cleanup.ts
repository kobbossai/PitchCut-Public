import { detectInstagramStamp } from './instagram-stamp.mjs'
import {getExportEngine,stopVideoEngine,trackVideoOutput,ffmpegProgressFlags} from './video'
type Box={x:number;y:number;width:number;height:number}
type Sample={time:number;boxes:Box[]|null;outro?:boolean;brightness?:number}
type Run={start:number;end:number;boxes:Box[]}
const enough=(a:Box,b:Box)=>Math.abs(a.x-b.x)<=8&&Math.abs(a.y-b.y)<=7&&Math.abs(a.width-b.width)<=18&&Math.abs(a.height-b.height)<=12
const union=(a:Box,b:Box)=>{const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y);return {x,y,width:Math.max(a.x+a.width,b.x+b.width)-x,height:Math.max(a.y+a.height,b.y+b.height)-y}}
export function isInstagramOutro(glyph:{x:number;y:number;w:number;h:number},w:number,h:number,brightness:number){
 const x=(glyph.x+glyph.w/2)/w,y=(glyph.y+glyph.h/2)/h
 return brightness<=65&&glyph.w/w>=.112&&glyph.w/w<=.23&&Math.abs(x-.5)<=.08&&y>=.34&&y<=.64
}
export function planInstagramExport(samples:Sample[],duration:number):{runs:Run[];trim:number}{
 let cutCandidate=duration,tail=0,misses=0
 const boundary=Math.max(.55,duration-Math.min(4.35, duration*.44))
 for(let j=samples.length-1;j>=0;j--){
  const s=samples[j]
  if(s.time<boundary)break
  if(s.outro===true){cutCandidate=s.time;tail++;misses=0;continue}
  if(tail>0&&misses<1&&(s.brightness??255)<=42&&cutCandidate-s.time<=.24){misses++;continue}
  if(tail===0&&duration-s.time<=.44&&(s.brightness??255)<28)continue
  break
 }
 let trim=tail>=2?cutCandidate:duration
 if(trim<duration){
  const pre=samples.filter(s=>s.time<trim&&trim-s.time<.8)
  const base=pre.filter(s=>s.boxes).at(-1)?.brightness
  const darkness=base!==undefined?Math.max(6,Math.min(52,base*.65)):52
  let j=pre.length-1
  while(j>=0&&(pre[j].brightness??255)<=darkness)j--
  // If the darkening starts just before the glyph resolves, stop on the
  // last bright main frame; don't freeze a frame from the dim branding.
  if(j>=0&&j<pre.length-1&&(pre[j].brightness??0)>=9&&
     (pre[j].brightness??0)-(pre[j+1].brightness??255)>=Math.max(6,(pre[j].brightness??0)*.30)&&pre[j+1].time-pre[j].time<=.25)
   trim=Math.min(trim,pre[j].time+.038)
 }
 const main=samples.filter(s=>s.time<trim&&!s.outro)
 const fixed=main.filter(s=>s.boxes)
 const covered=fixed.length?main.filter(s=>s.time>=fixed[0].time&&s.time<=fixed.at(-1)!.time):[]
 if(main.length>=3&&fixed.length>=3&&fixed.length*5>=covered.length*4&&fixed[0].time<=1.15&&
    trim-fixed.at(-1)!.time<=.80&&fixed.every(s=>s.boxes!.every((r,i)=>enough(fixed[0].boxes![i],r)))){
  return {trim,runs:[{start:fixed[0].time<=.16?0:Math.max(0,fixed[0].time-.08),end:trim,boxes:fixed.slice(1).reduce((x,s)=>x.map((b,i)=>union(b,s.boxes![i])),fixed[0].boxes!)}]}
 }
 const runs:Run[]=[]
 let i=0
 while(i<main.length){
  if(!main[i].boxes){i++;continue}
  const onset=i,anchor=main[i].boxes!
  let boxes=anchor
  while(i+1<main.length){
   let near=i+1
   while(near<main.length&&!main[near].boxes&&main[near].time-main[i].time<=1.1)near++
   if(near>=main.length||!main[near].boxes||main[near].time-main[i].time>1.1||!main[near].boxes!.every((b,j)=>enough(anchor[j],b)))break
   i=near;boxes=boxes.map((b,j)=>union(b,main[i].boxes![j]))
  }
  if(i>onset)runs.push({start:Math.max(0,main[onset].time-.09),end:Math.min(trim,main[i].time+.16),boxes})
  i++
 }
 return {trim,runs:runs.length<=8?runs:[]}
}
export async function cleanInstagramVideo(file:Blob,signal:AbortSignal,onScan?:(fraction:number)=>void,onProgress?:(fraction:number)=>void){
 const unchanged={video:file,removed:false}
 if(file.size<16||file.size>40*1024*1024||signal.aborted)return unchanged
 const url=URL.createObjectURL(file),video=document.createElement('video')
 video.muted=true;video.playsInline=true;video.preload='auto'
 function event(name:string,action:()=>void){
  return new Promise<void>((resolve,reject)=>{
   const clean=()=>{clearTimeout(timer);video.removeEventListener(name,ok);video.removeEventListener('error',fail);signal.removeEventListener('abort',fail)}
   const fail=()=>{clean();reject(Error('Cannot decode a video frame'))}
   const ok=()=>{clean();resolve()}
   const timer=setTimeout(fail,5500)
   video.addEventListener(name,ok,{once:true});video.addEventListener('error',fail,{once:true});signal.addEventListener('abort',fail,{once:true})
   if(signal.aborted)fail();else{try{action()}catch{fail()}}
  })
 }
 const id=crypto.randomUUID(),input=id+'.mov',output=id+'.mp4',audioFile=id+'.m4a'
 let engine:Awaited<ReturnType<typeof getExportEngine>> | undefined
 let reporter:ReturnType<typeof trackVideoOutput>|undefined
 const abort=()=>{if(engine)stopVideoEngine(engine)}
 signal.addEventListener('abort',abort,{once:true})
 try{
  await event('loadedmetadata',()=>{video.src=url})
  const W=video.videoWidth,H=video.videoHeight,d=video.duration
  if(W<192||H<192||W>2160||H>2160||W%2||H%2||!Number.isFinite(d)||d<.7||d>60)return unchanged
  const scale=Math.min(1,480/W,1024/H,Math.sqrt(550000/(W*H)))
  const w=Math.round(W*scale),h=Math.round(H*scale)
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h
  const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)return unchanged
  const times=[.035,d-.055]
  for(let t=.42;t<d-.08;t+=(d>30?.55:.32))times.push(t)
  for(let t=.11;t<Math.min(1.12,d-.08);t+=.12)times.push(t)
  for(let t=Math.max(.11,d-4.32);t<d-.07;t+=.14)times.push(t)
  times.sort((a,b)=>a-b)
  const seeks=times.filter((x,i)=>i===0||x-times[i-1]>=.035)
  const samples:Sample[]=[]
  for(let i=0;i<seeks.length;i++){
   const time=seeks[i]
   await event('seeked',()=>{video.currentTime=time})
   ctx.drawImage(video,0,0,w,h)
   const pixels=ctx.getImageData(0,0,w,h).data
   const result=detectInstagramStamp(pixels,w,h)
   if(result.status==='unsupported'||result.status==='ambiguous')return unchanged
   let sum=0,n=0
   for(let y=2;y<h;y+=8)for(let x=2;x<w;x+=8){const j=(y*w+x)*4;sum+=(2*pixels[j]+5*pixels[j+1]+pixels[j+2])/8;n++}
   const brightness=sum/n
   const outro=result.status==='candidate'&&isInstagramOutro(result.region.glyph,w,h,brightness)
   samples.push({time,outro,brightness,boxes:result.status==='candidate'&&!outro?[{x:result.region.glyph.x,y:result.region.glyph.y,width:result.region.glyph.w,height:result.region.glyph.h},result.region.handle]:null})
   onScan?.((i+1)/seeks.length)
  }
  const plan=planInstagramExport(samples,d)
  let trim=plan.trim
  const prior=samples.filter(s=>s.boxes&&s.time<trim+.1&&trim-s.time<=.65).at(-1)?.brightness
  if(trim<d&&prior!==undefined&&prior>=9){
   const floor=Math.max(7,Math.min(62,prior*.74))
   // Never hold a black transition frame. Check backwards from the fade
   // boundary at finer intervals than the main scanning grid.
   for(let i=0;i<10;i++){
    const moment=trim-.075-i*.033
    if(moment<=.45)break
    await event('seeked',()=>{video.currentTime=moment})
    ctx.drawImage(video,0,0,w,h)
    const p=ctx.getImageData(0,0,w,h).data
    let sum=0,n=0
    for(let y=2;y<h;y+=10)for(let x=2;x<w;x+=10){const j=(y*w+x)*4;sum+=(2*p[j]+5*p[j+1]+p[j+2])/8;n++}
    if(sum/n>=floor){trim=moment;break}
   }
  }
  const runs=plan.runs.filter(r=>r.start<trim).map(r=>({...r,end:Math.min(r.end,trim)}))
  if(!runs.length&&trim===d)return unchanged
  function nativeBox(b:Box,i:number){
   const x=Math.max(4,Math.floor((b.x-3)*W/w/2)*2)
   const y=Math.max(4,Math.floor((b.y-(i?4:3))*H/h/2)*2)
   const right=Math.min(W-4,Math.ceil((b.x+b.width+3)*W/w/2)*2)
   const bottom=Math.min(H-4,Math.ceil((b.y+b.height+(i?8:3))*H/h/2)*2)
   return {x,y,width:right-x,height:bottom-y}
  }
  const masks=runs.flatMap(r=>r.boxes.map((b,i)=>({...nativeBox(b,i),start:r.start,end:r.end})))
  if(masks.some(b=>b.width<12||b.height<12||b.width*b.height>W*H*.035))return unchanged
  const masksFilter=masks.map(b=>"delogo=x="+b.x+":y="+b.y+":w="+b.width+":h="+b.height+":show=0:enable='between(t,"+b.start.toFixed(3)+","+b.end.toFixed(3)+")'").join(',')
  engine=await getExportEngine(signal)
  signal.throwIfAborted()
  await engine.writeFile(input,new Uint8Array(await file.arrayBuffer()))
  let keep=trim
  if(trim<d){
   // Instagram may start the dim slate while the original audio is still playing.
   // Preserve that audio and hold the last clean frame without keeping the slate.
   keep=d
   const code=await engine.exec(['-v','error','-i',input,'-map','0:a:0','-vn','-c:a','aac','-b:a','48k','-movflags','+faststart',audioFile],45000)
   if(code===0){
    const audioBytes=await engine.readFile(audioFile)
    if(typeof audioBytes!=='string'&&audioBytes.length>16){
     const audio=document.createElement('audio'),audioUrl=URL.createObjectURL(new Blob([Uint8Array.from(audioBytes)],{type:'audio/mp4'}))
     try{
      const length=await new Promise<number>(resolve=>{
       const timer=setTimeout(()=>done(NaN),5000)
       const done=(v:number)=>{clearTimeout(timer);audio.onloadedmetadata=null;audio.onerror=null;signal.removeEventListener('abort',cancel);resolve(v)}
       const cancel=()=>done(NaN)
       signal.addEventListener('abort',cancel,{once:true})
       audio.onloadedmetadata=()=>done(audio.duration);audio.onerror=cancel
       if(signal.aborted)cancel();else{audio.preload='metadata';audio.src=audioUrl}
      })
      if(Number.isFinite(length)&&length>0)keep=Math.max(trim,Math.min(d,length+.025))
     }finally{audio.removeAttribute('src');audio.load();URL.revokeObjectURL(audioUrl)}
    }
   }
  }
  signal.throwIfAborted()
  const filters=[masksFilter,trim<d?'trim=duration='+trim.toFixed(3):'',keep>trim?'tpad=stop_mode=clone:stop_duration='+(keep-trim).toFixed(3):''].filter(Boolean).join(',')
  reporter=trackVideoOutput(keep,p=>onProgress?.(.12+.76*p))
  engine.on('log',reporter)
  const result=await engine.exec([...ffmpegProgressFlags,'-v','error','-noautorotate','-i',input,'-map','0:v:0','-map','0:a:0?','-map_metadata','-1',...(filters?['-vf',filters]:[]),...(trim<d?['-t',keep.toFixed(3)]:[]),'-fps_mode','passthrough','-c:v','libx264','-pix_fmt','yuv420p','-crf','19','-preset','veryfast','-c:a','aac','-movflags','+faststart','-fs',String(64*1024*1024),output],d>25?180000:90000)
  if(result!==0||signal.aborted)return unchanged
  onProgress?.(.93)
  const data=await engine.readFile(output)
  if(typeof data==='string'||data.length<16||data.length>64*1024*1024||String.fromCharCode(...data.slice(4,8))!=='ftyp')return unchanged
  // Re-open the already local output: verify the duration and each treated interval's midpoint.
  const candidate=new Blob([Uint8Array.from(data)],{type:'video/mp4'}),checkUrl=URL.createObjectURL(candidate)
  try{
   await event('loadedmetadata',()=>{video.src=checkUrl})
   if(Math.abs(video.duration-keep)>.17||video.videoWidth!==W||video.videoHeight!==H)return unchanged
   for(const time of [...new Set([...runs.flatMap(r=>[r.start+(r.end-r.start)*.2,r.start+(r.end-r.start)*.8]),...(trim<d?[Math.max(.025,trim-.06)]:[])])].sort((a,b)=>a-b)){
    await event('seeked',()=>{video.currentTime=time})
    ctx.drawImage(video,0,0,w,h)
    if(detectInstagramStamp(ctx.getImageData(0,0,w,h).data,w,h).status!=='no-match')return unchanged
   }
  }finally{URL.revokeObjectURL(checkUrl)}
  onProgress?.(.98)
  return {video:candidate,removed:true,trimmed:trim<d}
 }catch{return unchanged}
 finally{
  signal.removeEventListener('abort',abort)
  video.removeAttribute('src');video.load();URL.revokeObjectURL(url)
  if(engine&&!signal.aborted){
   const ff=engine
   if(reporter)ff.off('log',reporter)
   await Promise.all([input,output,audioFile].map(f=>ff.deleteFile(f).catch(()=>{})))
  }
 }
}