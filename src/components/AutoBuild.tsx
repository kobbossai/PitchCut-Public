import VideoTransfer,{VideoDownload} from './VideoTransfer'

import {useEffect,useRef,useState} from 'react'
import { inspectAutoBuildPicture,inspectAutoBuildPictureFallback } from '../lib/auto-build-picture'
import { transcribeMedia } from '../lib/analysis'
import { combineClips } from '../lib/combine'
import { beatNames,isLayout,layouts,inLayoutOrder,missingBeats,suggestOrder,type Layout,type Role,type TakeLabel,type TakeText } from '../lib/auto-build'
import type { StoredClip } from '../lib/storage'
import type { SaveFinished } from '../lib/finished-videos'
import './CombineStudio.css'
import './AutoBuild.css'

const settingsKey='pitchcut-auto-build-layout-v1'
const draftKey='pitchcut-auto-build-draft-v1'
const readDraft=():TakeLabel[]=>{
  try{
    const d=JSON.parse(localStorage.getItem(draftKey)??'[]')
    return Array.isArray(d)?d.slice(0,10).filter(t=>t&&typeof t.id==='string'&&typeof t.text==='string'&&typeof t.reason==='string'&&typeof t.role==='string'&&Object.hasOwn(beatNames,t.role)):[]
  }catch{return []}
}
const getPreset=():Layout=>{
  try{const saved=localStorage.getItem(settingsKey);return isLayout(saved)?saved:'marty'}catch{return 'marty'}
}

export default function AutoBuild({clips,initial,close,onCaptionDraft,onFinished}:{clips:StoredClip[];initial:string[];close:()=>void;onCaptionDraft:(blob:Blob)=>Promise<void>;onFinished:SaveFinished}){
 const [layout,setLayout]=useState(getPreset)
 const [restored]=useState(()=>readDraft().filter(t=>clips.some(c=>c.id===t.id)))
 const [ids,setIds]=useState(()=>initial.length>=2?initial.slice(0,10):restored.map(t=>t.id))
 const [labels,setLabels]=useState<TakeLabel[]>(()=>restored.filter(t=>initial.length<2||initial.includes(t.id)).map(t=>{
  if(t.role==='review'||t.role==='skip'||t.role==='outro'||layouts[getPreset()].beats.includes(t.role))return t
  return {...t,role:'review',reason:'Choose a section in this layout.'}
 }))
 const [includeFades,setIncludeFades]=useState(true)
 const [allowMissing,setAllowMissing]=useState(false)
 const [job,setJob]=useState<{kind:'scan'|'render'|'captions';label:string;portion:number}|null>(null)
 const [error,setError]=useState('')

 const [watchTake,setWatchTake]=useState<string|null>(null)
 const [watchUrl,setWatchUrl]=useState('')
 useEffect(()=>{
   const file=clips.find(c=>c.id===watchTake)?.file
   if(!file){setWatchUrl('');return}
   const url=URL.createObjectURL(file)
   setWatchUrl(url)
   return ()=>URL.revokeObjectURL(url)
 },[watchTake,clips])
 const [output,setOutput]=useState<{url:string;blob:Blob;removed:number;total:number;transitions:{at:number;duration:number}[]}|null>(null)
 const closeButton=useRef<HTMLButtonElement>(null), outputUrl=useRef<string|null>(null)
 const abort=useRef<AbortController|null>(null), running=useRef(false)
 const invalidate=()=>{if(outputUrl.current)URL.revokeObjectURL(outputUrl.current);outputUrl.current=null;setOutput(null);setError('')}
 useEffect(()=>{
  const previous=document.activeElement
  closeButton.current?.focus()
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!running.current)close()}
  window.addEventListener('keydown',key)
  return ()=>{abort.current?.abort();if(outputUrl.current)URL.revokeObjectURL(outputUrl.current);window.removeEventListener('keydown',key);requestAnimationFrame(()=>{if(previous instanceof HTMLElement)previous.focus()})}
 },[close])
 useEffect(()=>{try{localStorage.setItem(settingsKey,layout)}catch{/* Keep working without storage. */}},[layout])
 useEffect(()=>{
  if(!labels.length)return
  try{localStorage.setItem(draftKey,JSON.stringify(labels))}catch{/* Keep working without storage. */}
 },[labels])
 const existing=new Map(clips.map(c=>[c.id,c]))
 const selected=ids.map(id=>existing.get(id)).filter((c):c is StoredClip=>!!c)
 const includedLabels=labels.filter(t=>ids.includes(t.id)&&existing.has(t.id))
 const complete=selected.length>=2&&includedLabels.length===selected.length
 const missing=missingBeats(includedLabels,layout)
 const unresolved=includedLabels.some(t=>t.role==='review')
 const sequence=inLayoutOrder(includedLabels,layout)
 const slots=layouts[layout].beats

 const analyse=async()=>{
  if(running.current||selected.length<2)return
  running.current=true;invalidate();setAllowMissing(false)
  setJob({kind:'scan',label:'Getting ready to listen',portion:0})
  const controller=new AbortController();abort.current=controller
  const takes:TakeText[]=[]
  try{
   for(let i=0;i<selected.length;i++){
    const clip=selected[i];controller.signal.throwIfAborted()
    setJob({kind:'scan',label:'Listening to clip '+(i+1)+' of '+selected.length,portion:i/selected.length})
    setJob({kind:'scan',label:'Looking at clip '+(i+1)+' of '+selected.length,portion:i/selected.length})
    const visual=await inspectAutoBuildPicture(clip.file,clip.duration,controller.signal)
    try{
     const speech=clip.analysis?.transcript?.trim()?clip.analysis:await transcribeMedia(clip.file,(p,label)=>setJob({kind:'scan',label:'Clip '+(i+1)+' of '+selected.length+': '+label,portion:(i+p)/selected.length}),controller.signal)
     takes.push({id:clip.id,text:speech.transcript.slice(0,1400),visual,duration:clip.duration})
    }catch{
     controller.signal.throwIfAborted()
     takes.push({id:clip.id,text:'',unavailable:true,visual,duration:clip.duration})
    }
   }
   controller.signal.throwIfAborted()
   const firstPass=suggestOrder(takes.map(t=>({...t,duration:undefined})),layout)
   if(!firstPass.some(t=>t.role==='hook')){
    const candidates=firstPass.filter(t=>t.role==='review'&&!t.visual&&(!t.text.trim()||t.reason.startsWith('More than one take matches Hook'))).slice(0,3)
    for(const [i,candidate] of candidates.entries()){
     const clip=selected.find(c=>c.id===candidate.id)
     const take=takes.find(t=>t.id===candidate.id)
     if(!clip||!take)continue
     setJob({kind:'scan',label:'Checking picture '+(i+1)+' of '+candidates.length,portion:.96})
     try{take.visual=await inspectAutoBuildPictureFallback(clip.file,clip.duration,controller.signal)}
     catch{controller.signal.throwIfAborted()}
    }
   }
   const base=suggestOrder(takes,layout)
   controller.signal.throwIfAborted()
   setLabels(base)
  }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Could not read the clips.')}
  finally{abort.current=null;running.current=false;setJob(null)}
 }
 const exportController=useRef<AbortController|null>(null)
 const [exportProgress,setExportProgress]=useState<{label:string;percent?:number;eta?:number;finishing?:boolean}|null>(null)
 const build=async()=>{
  if(running.current||!complete||unresolved||sequence.length<2||(missing.length>0&&!allowMissing))return
  const controller=new AbortController();exportController.current=controller
  setExportProgress({label:'Getting your clips ready...'})
  running.current=true;invalidate();setJob({kind:'render',label:'Getting your draft ready',portion:0})
  try{
   const {blob,...details}=await combineClips(sequence.map(t=>existing.get(t.id)!),includeFades,(label,portion,eta)=>setExportProgress({label,percent:portion===undefined?undefined:Math.floor(portion*100),eta}),controller.signal)
   controller.signal.throwIfAborted();setExportProgress({label:'Finishing your video...',percent:99,finishing:true})
   const url=URL.createObjectURL(blob);outputUrl.current=url;setOutput({url,blob,...details})
   if(!await onFinished(blob,'PitchCut-auto-build.mp4','Auto Build'))setError('The MP4 was not saved to Library. Download it before closing.')
  }catch(e){setError(controller.signal.aborted?'Export cancelled. Your original clips are unchanged.':e instanceof Error?e.message:'Could not make the draft. Your original clips are unchanged.')}
  finally {exportController.current=null;setExportProgress(null);running.current=false;setJob(null)}
 }
 const changeRole=(id:string,role:Role)=>{
  invalidate();setAllowMissing(false)
  setLabels(old=>old.map(t=>t.id===id?{...t,role,manual:true,reason:'Placed by you.'}:t))
 }
 const switchLayout=(value:Layout)=>{
  if(!isLayout(value))return
  invalidate();setAllowMissing(false);setLayout(value)
  setLabels(old=>{const revised=suggestOrder(old,value);return revised});
 }
 const move=(id:string,delta:number)=>{
  const item=sequence.find(t=>t.id===id)
  const same=sequence.filter(t=>t.role===item?.role)
  const pos=same.findIndex(t=>t.id===id),destination=same[pos+delta]
  if(!item||!destination)return
  invalidate();setLabels(old=>{
   const a=[...old],from=a.findIndex(t=>t.id===id),to=a.findIndex(t=>t.id===destination.id)
   ;[a[from],a[to]]=[a[to],a[from]]
   return a
  })
 }
 return <div className="pc-combine-overlay">
    {exportProgress&&<VideoTransfer label={exportProgress.label} percent={exportProgress.percent} eta={exportProgress.eta} onCancel={exportProgress.finishing?undefined:()=>exportController.current?.abort()}/>}<section className="pc-combine-panel pc-auto-panel" role="dialog" aria-modal="true" aria-labelledby="pc-auto-title">
  <div className="pc-combine-title"><h2 id="pc-auto-title">Auto Build</h2><button ref={closeButton} type="button" className="button ghost" disabled={!!job} onClick={close}>Close</button></div>
  <p>Add takes in any order. PitchCut looks at the clips and listens on this device, suggests a structure, and lets you check it before building the video.</p>
  <label className="pc-auto-layout">Video structure <select aria-label="Video structure" value={layout} disabled={!!job} onChange={e=>switchLayout(e.target.value as Layout)}>
   {(Object.keys(layouts) as Layout[]).map(key=><option key={key} value={key}>{layouts[key].name}</option>)}
  </select></label>
  <details open={!complete}>
   <summary>Choose clips ({selected.length} of 10)</summary>
   <ul className="pc-auto-select">{clips.map(c=><li key={c.id}><label><input type="checkbox" checked={ids.includes(c.id)} disabled={!!job||(!ids.includes(c.id)&&ids.length>=10)} onChange={()=>{
    invalidate();setAllowMissing(false);setIds(old=>old.includes(c.id)?old.filter(id=>id!==c.id):old.length<10?[...old,c.id]:old)
   }}/><span>{c.name}</span></label></li>)}</ul>
  </details>
  <button type="button" className="button secondary" disabled={!!job||selected.length<2} onClick={()=>void analyse()}>{includedLabels.length?'Analyse takes again':'Analyse takes'}</button>
  {includedLabels.length>0&&<div className="pc-auto-beats" aria-label="Proposed order">
   {[...slots,'outro','review','skip'].map((role)=>{
    const group=(role==='review'||role==='skip'?includedLabels:sequence).filter(t=>t.role===role)
    if((role==='review'||role==='skip'||role==='outro')&&!group.length)return null
    return <section key={role} className="pc-auto-beat" data-beat={role}>
      <h3>{beatNames[role as Role]}</h3>
      {!group.length&&<p>Nothing found for this section.</p>}
      {group.map((t,i)=><div key={t.id} className="pc-auto-take"><strong>{existing.get(t.id)?.name}</strong>
        <p>{t.reason}</p>{t.text&&<blockquote>{t.text}</blockquote>}
        <button type="button" className="button ghost" aria-label={'Preview '+existing.get(t.id)?.name} aria-expanded={watchTake===t.id} disabled={!!job} onClick={()=>setWatchTake(id=>id===t.id?null:t.id)}>{watchTake===t.id?'Hide preview':'Preview clip'}</button>
        {watchTake===t.id&&watchUrl&&<video controls playsInline preload="metadata" src={watchUrl} style={{width:'100%',maxHeight:'13rem'}}/>}
        <label>Place this clip <select aria-label={'Role for '+existing.get(t.id)?.name} value={t.role} disabled={!!job} onChange={e=>changeRole(t.id,e.target.value as Role)}>
          {(['review',...slots,'outro','skip'] as Role[]).map(r=><option key={r} value={r}>{beatNames[r]}</option>)}
        </select></label>
        {group.length>1&&role!=='review'&&role!=='skip'&&<div className="pc-auto-buttons">
         <button type="button" className="icon-button" aria-label={'Move '+existing.get(t.id)?.name+' earlier in this section'} onClick={()=>move(t.id,-1)} disabled={!!job||i===0}>Ã¢â€ â€˜</button>
         <button type="button" className="icon-button" aria-label={'Move '+existing.get(t.id)?.name+' later in this section'} onClick={()=>move(t.id,1)} disabled={!!job||i===group.length-1}>Ã¢â€ â€œ</button>
        </div>}
      </div>)}
    </section>
   })}

   {complete&&unresolved&&<p role="status">Place each undecided clip or choose to leave it out before making the draft.</p>}
   {complete&&missing.length>0&&<label className="pc-auto-confirm"><input type="checkbox" checked={allowMissing} disabled={!!job} onChange={e=>setAllowMissing(e.target.checked)}/> Build without {missing.map(b=>beatNames[b]).join(', ')}</label>}
   <label className="pc-auto-confirm"><input type="checkbox" checked={includeFades} disabled={!!job} onChange={e=>{invalidate();setIncludeFades(e.target.checked)}}/> Short fades between clips</label>
   <button type="button" className="button primary" disabled={!!job||!complete||unresolved||sequence.length<2||(missing.length>0&&!allowMissing)} onClick={()=>void build()}>Build review draft</button>
  </div>}
  {job&&<div role="status"><p>{job.label}</p><progress value={job.portion} max={1}/><p>Keep PitchCut open while it works.</p>
    {job.kind==='scan'&&<button type="button" className="button ghost" onClick={()=>abort.current?.abort()}>Cancel analysis</button>}</div>}
  {error&&<p role="alert">{error}</p>}
  {output&&<div className="pc-combine-result" data-testid="auto-build-preview">
    <h3>Draft video ready to review</h3><p>{output.total.toFixed(1)} seconds Ã‚Â· {output.removed.toFixed(1)} seconds of dead air removed</p>
    <video controls playsInline src={output.url}/>
    <button type="button" className="button secondary" disabled={!!job} onClick={async()=>{
     if(running.current)return
     running.current=true;setError('');setJob({kind:'captions',label:'Opening the draft in Studio',portion:0.95})
     try{await onCaptionDraft(output.blob)}catch(e){setError(e instanceof Error?e.message:'Could not open this draft.')}
     finally{running.current=false;setJob(null)}
    }}>Generate captions in Studio</button>
    <VideoDownload className="button primary" download="PitchCut-auto-build.mp4" href={output.url}>Download draft MP4</VideoDownload>
  </div>}
 </section></div>
}


