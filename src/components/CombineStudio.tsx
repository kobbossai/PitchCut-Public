import VideoTransfer,{VideoDownload} from './VideoTransfer'

import { useEffect,useRef,useState } from 'react'
import type { StoredClip } from '../lib/storage'
import type { SaveFinished } from '../lib/finished-videos'
import { combineClips } from '../lib/combine'
import './CombineStudio.css'

export default function CombineStudio({clips,initial,close,onCaptionDraft,onFinished}:{clips:StoredClip[];initial:string[];close:()=>void;onCaptionDraft:(blob:Blob)=>Promise<void>;onFinished:SaveFinished}){
  const [order,setOrder]=useState(initial.filter(id=>clips.some(c=>c.id===id)).slice(0,10))
  const [fade,setFade]=useState(()=>true)
  const [job,setJob]=useState<{label:string;portion:number}|null>(null)
  const [error,setError]=useState('')
  const [result,setResult]=useState<{url:string;blob:Blob;removed:number;total:number;transitions:{at:number;duration:number}[]}|null>(null)
  const start=useRef<HTMLButtonElement>(null),url=useRef<string|null>(null),running=useRef(false)
  const invalidate=()=>{if(url.current)URL.revokeObjectURL(url.current);url.current=null;setResult(null);setError('')}
  useEffect(()=>{
    const before=document.activeElement
    start.current?.focus()
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!running.current)close()}
    window.addEventListener('keydown',key)
    return ()=>{if(url.current)URL.revokeObjectURL(url.current);window.removeEventListener('keydown',key);requestAnimationFrame(()=>{if(before instanceof HTMLElement)before.focus()})}
  },[close])
  const move=(i:number,by:number)=>{
    invalidate()
    setOrder(previous=>{const a=[...previous];[a[i],a[i+by]]=[a[i+by],a[i]];return a})
  }
 const exportController=useRef<AbortController|null>(null)
 const [exportProgress,setExportProgress]=useState<{label:string;percent?:number;eta?:number;finishing?:boolean}|null>(null)
  const run=async()=>{
    if(running.current||order.length<2||order.length>10)return
  const controller=new AbortController();exportController.current=controller
  setExportProgress({label:'Getting your clips ready...'})
  running.current=true;invalidate();setJob({label:'Getting clips ready',portion:0})
    try{
      const chosen=order.map(id=>clips.find(c=>c.id===id)).filter((c):c is StoredClip=>!!c)
      const {blob,...details}=await combineClips(chosen,fade,(label,portion,eta)=>setExportProgress({label,percent:portion===undefined?undefined:Math.floor(portion*100),eta}),controller.signal)
      controller.signal.throwIfAborted();setExportProgress({label:'Finishing your video...',percent:99,finishing:true})
      const resultUrl=URL.createObjectURL(blob);url.current=resultUrl;setResult({url:resultUrl,blob,...details})
   if(!await onFinished(blob,'PitchCut-combine.mp4','Combine'))setError('The MP4 was not saved to Library. Download it before closing.')
    }catch(e){setError(controller.signal.aborted?'Export cancelled. Your original clips are unchanged.':e instanceof Error?e.message:'Could not combine these clips. Your originals are unchanged.')}
    finally{exportController.current=null;setExportProgress(null);setJob(null);running.current=false}
  }
  const display=[...order,...clips.filter(c=>!order.includes(c.id)).map(c=>c.id)]
  return <div className="pc-combine-overlay">
    {exportProgress&&<VideoTransfer label={exportProgress.label} percent={exportProgress.percent} eta={exportProgress.eta} onCancel={exportProgress.finishing?undefined:()=>exportController.current?.abort()}/>}
    <section className="pc-combine-panel" role="dialog" aria-modal="true" aria-labelledby="combine-title">
      <div className="pc-combine-title"><h2 id="combine-title">Combine clips</h2>
        <button ref={start} type="button" className="button ghost" onClick={close} disabled={!!job}>Close</button></div>
      <p>Choose 2–10 short clips. PitchCut trims quiet gaps and makes one vertical MP4. Originals stay untouched.</p>
      <p aria-live="polite">{order.length} of 10 clips selected</p>
      <ol className="pc-combine-order">{display.map(id=>{
        const clip=clips.find(c=>c.id===id)
        if(!clip)return null
        const i=order.indexOf(id),inOrder=i>=0
        return <li key={id}><label><input type="checkbox" checked={inOrder} disabled={!!job||(!inOrder&&order.length>=10)} onChange={()=>{
          invalidate();setOrder(o=>o.includes(id)?o.filter(c=>c!==id):o.length<10?[...o,id]:o)
        }}/><span>{inOrder?String(i+1)+'. ':''}{clip.name}</span></label>
        {inOrder&&<div><button type="button" className="icon-button" aria-label={'Move '+clip.name+' up'} disabled={i===0||!!job} onClick={()=>move(i,-1)}>↑</button>
          <button type="button" className="icon-button" aria-label={'Move '+clip.name+' down'} disabled={i===order.length-1||!!job} onClick={()=>move(i,1)}>↓</button></div>}</li>
      })}</ol>
      <label className="pc-combine-transition">Transitions <select value={fade?'fade':'cut'} disabled={!!job} onChange={e=>{invalidate();setFade(e.target.value==='fade')}}><option value="fade">Short fades</option><option value="cut">Straight cuts</option></select></label>
      <button type="button" className="button primary" disabled={order.length<2||!!job} onClick={()=>void run()}>Tidy and combine</button>
      {job&&<div role="status"><p>{job.label}</p><progress max={1} value={job.portion}/><p>Keep PitchCut open while it works.</p></div>}
      {error&&<p role="alert">{error}</p>}
      {result&&<div className="pc-combine-result" data-testid="combined-result">
        <h3>Combined video ready</h3>
        <p data-testid="combine-summary">{result.removed.toFixed(1)} seconds of dead air removed · {result.transitions.length} fades · {result.total.toFixed(1)} seconds</p>
        <video src={result.url} controls playsInline data-testid="combined-preview"/>
        <button type="button" className="button secondary" disabled={!!job} onClick={async ()=>{
          if(running.current)return
          running.current=true;setError('');setJob({label:'Opening the combined video in Studio',portion:0.95})
          try{await onCaptionDraft(result.blob)}
          catch(e){setError(e instanceof Error?e.message:'Could not open the combined video for captions.')}
          finally{running.current=false;setJob(null)}
        }}>Generate captions in Studio</button>
        <VideoDownload className="button primary" href={result.url} download="PitchCut-combined.mp4">Download combined MP4</VideoDownload>
      </div>}
    </section>
  </div>
}
