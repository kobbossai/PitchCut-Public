import {getExportEngine,stopVideoEngine} from './video'

﻿export type VisualTake = {reveal:number;detail:number}

const size=36
const points=[.025,.12,.27,.48,.79]
const mean=(values:number[])=>values.reduce((a,b)=>a+b,0)/values.length
const clamp=(n:number)=>Math.max(0,Math.min(1,n))

// A local, category-agnostic look at composition and movement. Motion on the
// outside of a shot is discounted: pans and wobble aren't product reveals.
export function visualTakeFromFrames(frames:Uint8ClampedArray[]):VisualTake {
 if(frames.length<4||frames.some(f=>f.length!==size*size*4))return {reveal:0,detail:0}
 const scores:{center:number;outside:number;edge:number;salience:number}[]=[]
 for(let n=0;n<frames.length;n++){
  const data=frames[n], prior=frames[n-1]
  let core=0,rim=0,sc=0,sr=0,m0=0,m1=0,e0=0,e1=0,l0=0,l1=0
  for(let y=1;y<size-1;y++)for(let x=1;x<size-1;x++){
   const i=4*(y*size+x)
   const g=(j:number)=>.299*data[j]+.587*data[j+1]+.114*data[j+2]
   const corePoint=x>=size*.21&&x<size*.79&&y>=size*.18&&y<size*.82
   const edges=(Math.abs(g(i)-g(i+4))+Math.abs(g(i)-g(i+4*size)))/510
   const motion=prior?(Math.abs(data[i]-prior[i])+Math.abs(data[i+1]-prior[i+1])+Math.abs(data[i+2]-prior[i+2]))/765:0
   const saturation=(Math.max(data[i],data[i+1],data[i+2])-Math.min(data[i],data[i+1],data[i+2]))/255
   if(corePoint){core++;m0+=motion;e0+=edges;l0+=g(i);sc+=saturation}
   else{rim++;m1+=motion;e1+=edges;l1+=g(i);sr+=saturation}
  }
  const center=m0/core,outside=m1/rim
  scores.push({center,outside,edge:e0/core, salience:Math.max(0,e0/core-e1/rim)*3+Math.abs(l0/core-l1/rim)/255*.26+Math.max(0,sc/core-sr/rim)*.30})
 }
 const focal=(s:typeof scores[number])=>Math.max(0,s.center-s.outside*1.6)
 const first=scores.slice(1,4), rest=scores.slice(3)
 const pop=Math.max(...first.map(focal))
 const sal=mean(scores.slice(1).map(s=>s.salience))
 const settling=mean(scores.slice(-2).map(s=>s.salience))
 const clarityGain=Math.max(0,settling-scores[0].salience)
 const tailFocal=mean(scores.slice(-2).map(focal))
 const reveal=clamp(pop*4.2+clarityGain*1.9+sal*.48-tailFocal*1.5)
 const sustained=mean(rest.map(focal))
 const detail=clamp(sal*1.7+sustained*3.6+mean(scores.map(s=>s.edge))*2.6)
 return {reveal,detail}
}

export async function inspectAutoBuildPicture(file:Blob,duration:number,signal:AbortSignal):Promise<VisualTake|undefined> {
 if(!Number.isFinite(duration)||duration<.35)return
 const video=document.createElement('video'), canvas=document.createElement('canvas')
 video.muted=true;video.playsInline=true;video.preload='auto'
 canvas.width=size;canvas.height=size
 const ctx=canvas.getContext('2d',{willReadFrequently:true})
 if(!ctx)return
 const url=URL.createObjectURL(file)
 const started=performance.now()
 function atFrame(time?:number){
  return new Promise<void>((resolve,reject)=>{
   const done=(error?:unknown)=>{
    clearInterval(poll);clearTimeout(timeout)
    signal.removeEventListener('abort',abort)
    video.removeEventListener('loadeddata',ready);video.removeEventListener('seeked',ready);video.removeEventListener('error',failed)
    if(error)reject(error);else resolve()
   }
   const abort=()=>done(signal.reason??new DOMException('Cancelled','AbortError'))
   const failed=()=>done(new Error('Preview frames could not be decoded.'))
   const ready=()=>{if(!video.seeking&&video.readyState>=2&&(time===undefined||Math.abs(video.currentTime-time)<.04))done()}
   const timeout=window.setTimeout(failed,Math.max(100,Math.min(1800,4500-(performance.now()-started))))
   const poll=window.setInterval(ready,45)
   if(signal.aborted){abort();return}
   signal.addEventListener('abort',abort,{once:true})
   video.addEventListener('loadeddata',ready);video.addEventListener('seeked',ready);video.addEventListener('error',failed)
   try{if(time===undefined){video.src=url;video.load()}else video.currentTime=time;ready()}catch(e){done(e)}
  })
 }
 try{
  await atFrame()
  const len=Math.min(duration,Number.isFinite(video.duration)?video.duration:duration)
  const windowLength=Math.min(len,3.6)
  const frames:Uint8ClampedArray[]=[]
  for(const p of points){await atFrame(Math.min(len-.035,p*windowLength));ctx.drawImage(video,0,0,size,size);frames.push(ctx.getImageData(0,0,size,size).data)}
  // Some HDR/HEVC players report a ready frame but paint it entirely black.
  if(frames.every(f=>!f.some((v,i)=>i%4!==3&&v>12)))return
  return visualTakeFromFrames(frames)
 }catch{signal.throwIfAborted();return}
 finally{video.removeAttribute('src');video.load();URL.revokeObjectURL(url)}
}



export async function inspectAutoBuildPictureFallback(file:Blob,duration:number,signal:AbortSignal):Promise<VisualTake|undefined>{
 const len=Math.min(duration,3.6)
 if(!Number.isFinite(len)||len<.35)return
 const engine=await getExportEngine(signal)
 const src='auto-picture-'+crypto.randomUUID()+'.mov',dst=src+'.rgba'
 const abort=()=>stopVideoEngine(engine)
 signal.addEventListener('abort',abort,{once:true})
 try{
  signal.throwIfAborted()
  await engine.writeFile(src,new Uint8Array(await file.arrayBuffer()))
  const fps=5/len
  const status=await engine.exec(['-i',src,'-map','0:v:0','-an','-t',len.toFixed(3),'-filter_threads','1','-vf','fps='+fps.toFixed(4)+':start_time=0,scale=36:36,format=rgba','-frames:v','5','-f','rawvideo',dst],35_000)
  if(status)return
  const raw=await engine.readFile(dst)
  if(typeof raw==='string')return
  const result:Uint8ClampedArray[]=[]
  for(let i=0;i+size*size*4<=raw.length;i+=size*size*4)result.push(new Uint8ClampedArray(raw.slice(i,i+size*size*4)))
  if(result.length>=4&&!result.every(f=>!f.some((v,i)=>i%4!==3&&v>12)))return visualTakeFromFrames(result)
 }catch{signal.throwIfAborted()}
 finally{
  signal.removeEventListener('abort',abort)
  if(!signal.aborted)await Promise.all([engine.deleteFile(src),engine.deleteFile(dst)].map(p=>p.catch(()=>undefined)))
 }
}
