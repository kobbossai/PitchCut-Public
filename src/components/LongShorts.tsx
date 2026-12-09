import {useEffect,useRef,useState} from 'react'
import {transcribeHighlightMedia,type SpeechWord} from '../lib/analysis'
import {sampleMotion,suggestShorts,type Motion,type Moment} from '../lib/long-shorts'
import {defaultClipEdit,renderReel} from '../lib/reel-edit'
import type {SaveFinished} from '../lib/finished-videos'
import {formatTime} from '../lib/video'
import VideoTransfer,{VideoDownload} from './VideoTransfer'
import './CombineStudio.css'
import SaveToPhotos from './SaveToPhotos'
import './LongShorts.css'

const limit=160*1024*1024
type Media={file:File;duration:number;width:number;height:number}
type Result={url:string;name:string;saved:boolean;blob:Blob}
export default function LongShorts({close,onFinished}:{close:()=>void;onFinished:SaveFinished}){
 const [file,setFile]=useState<File|null>(null),[url,setUrl]=useState(''),[media,setMedia]=useState<Media|null>(null)
 const [picks,setPicks]=useState<Moment[]>([]),[selected,setSelected]=useState(0)
 const [fit,setFit]=useState(false),[error,setError]=useState(''),[note,setNote]=useState('')
 const [scan,setScan]=useState<{label:string;percent:number}|null>(null)
 const [render,setRender]=useState<{percent:number;eta?:number;finishing?:boolean}|null>(null)
 const [outputs,setOutputs]=useState<Record<number,Result>>({})
 const controller=useRef<AbortController|null>(null), player=useRef<HTMLVideoElement>(null)
 const urls=useRef(new Set<string>()), picker=useRef<HTMLInputElement>(null)
 const busy=!!(scan||render),draft=picks[selected]
 const playable=!!(draft&&media&&draft.start>=0&&draft.end<=media.duration&&draft.end-draft.start>=1&&draft.end-draft.start<=60)
 useEffect(()=>{
  if(!file){setUrl('');return}
  const src=URL.createObjectURL(file);setUrl(src)
  return ()=>URL.revokeObjectURL(src)
 },[file])
 useEffect(()=>()=>{controller.current?.abort();for(const u of urls.current)URL.revokeObjectURL(u)},[])
 const choose=(f:File|undefined)=>{
  if(!f)return
  setError('');setNote('');setMedia(null);setFile(null);setPicks([]);setSelected(0);setFit(false)
  for(const u of urls.current)URL.revokeObjectURL(u)
  urls.current.clear();setOutputs({})
  if(f.size>limit){setError('This first version accepts videos up to 160 MB. Try a shorter copy.');return}
  setFile(f)
 }
 const analyse=async()=>{
  const video=player.current
  if(!media||!video||controller.current)return
  video.pause()
  const abort=new AbortController();controller.current=abort
  setError('');setNote('');setPicks([]);setSelected(0)
  for(const u of urls.current)URL.revokeObjectURL(u)
  urls.current.clear();setOutputs({})
  setScan({label:'Looking for changes in the picture',percent:0})
  let picture:Motion[]=[],words:SpeechWord[]=[]
  try{
   try{picture=await sampleMotion(video,media.duration,abort.signal,p=>setScan({label:'Looking for changes in the picture',percent:Math.floor(p*25)}))}
   catch{abort.signal.throwIfAborted()}
   try{const result=await transcribeHighlightMedia(media.file,(p,label)=>setScan({label,percent:25+Math.floor(74*p)}),abort.signal);words=result.words}
   catch{abort.signal.throwIfAborted();setNote('Speech could not be analysed. Any suggestions are based on changes in the picture, not what was said.')}
   abort.signal.throwIfAborted()
   const next=suggestShorts(words,picture,media.duration)
   setPicks(next)
   if(next.length)video.currentTime=next[0].start
   else setError('No strong moments found. Try a clearer recording, or trim it yourself in Reel Edit.')
  }catch{if(abort.signal.aborted)setNote('Scan cancelled. Your original is unchanged.');else setError('Could not scan this video.')}
  finally{controller.current=null;setScan(null)}
 }
 const select=(i:number)=>{
  setSelected(i);setError('')
  if(player.current){player.current.pause();player.current.currentTime=picks[i].start}
 }
 const adjust=(side:'start'|'end',value:number)=>{
  if(!media||!Number.isFinite(value))return
  player.current?.pause()
  setPicks(items=>items.map((m,i)=>i===selected?{...m,[side]:Math.max(0,Math.min(media.duration,value))}:m))
 }
 const preview=()=>{
  if(!playable||!draft||!player.current)return
  const v=player.current;v.currentTime=draft.start;void v.play().catch(()=>setError('Could not start the preview. Use the video play button.'))
 }
 const save=async()=>{
  if(!playable||!media||!draft||controller.current)return
  const abort=new AbortController();controller.current=abort
  player.current?.pause();setError('');setRender({percent:0})
  try{
   const out=await renderReel([{blob:media.file,duration:media.duration,width:media.width,height:media.height,edit:{...defaultClipEdit(media.duration),from:draft.start,to:draft.end,fill:fit}}],null,null,'9:16',false,{x:0,y:0,size:1,start:0,mainVolume:1},()=>{},null,[],[],'1080-30',p=>setRender({percent:p.percent??0,eta:p.etaSeconds}),abort.signal)
   abort.signal.throwIfAborted();setRender({percent:99,finishing:true})
   const name='PitchCut-short-'+(selected+1)+'.mp4', nextUrl=URL.createObjectURL(out)
   urls.current.add(nextUrl)
   let saved=false
   try{saved=await onFinished(out,name,'Auto Build')}catch{/* Keep the local download if storage fails. */}
   setOutputs(old=>({...old,[selected]:{url:nextUrl,name,saved,blob:out}}))
  }catch(e){setError(abort.signal.aborted?'Export cancelled. Your original is unchanged.':e instanceof Error?e.message:'Could not export this short.')}
  finally{controller.current=null;setRender(null)}
 }
 return <div className="pc-combine-overlay"><section className="pc-combine-panel pc-long-shorts" role="dialog" aria-modal="true" aria-labelledby="pc-shorts-title" onKeyDown={e=>{if(e.key==='Escape'&&!busy)close()}}>
  <div className="pc-combine-title"><h2 id="pc-shorts-title">Long Video to Shorts</h2><button autoFocus className="button ghost" type="button" disabled={busy} onClick={close}>Close</button></div>
  <p>Find up to five moments worth sharing. Review each cut before exporting. Your footage stays on this device and nothing posts automatically.</p>
  <input className="visually-hidden" aria-label="Source video" ref={picker} type="file" accept="video/*,.mov,.m4v" disabled={busy} onChange={e=>{choose(e.target.files?.[0]);e.target.value=''}}/>
  <button className="button primary" type="button" disabled={busy} onClick={()=>picker.current?.click()}>{file?'Choose a different video':'Choose one video'}</button>
  {!file&&<small>One video, up to 10 minutes and 160 MB.</small>}
  {file&&<p className="pc-shorts-filename">{file.name}</p>}
  {!!url&&<video ref={player} src={url} controls={!busy} playsInline preload="metadata" className={fit?'pc-shorts-fill':''}
   onLoadedMetadata={e=>{
    const v=e.currentTarget
    if(!Number.isFinite(v.duration)||v.duration>600||v.duration<8||!v.videoWidth){setMedia(null);setError('Choose a playable video between 8 seconds and 10 minutes.');return}
    if(file)setMedia({file,duration:v.duration,width:v.videoWidth,height:v.videoHeight})
   }} onError={()=>{setMedia(null);setError('This device could not open the video. Try an MP4.')}} onTimeUpdate={e=>{if(draft&&!busy&&e.currentTarget.currentTime>=draft.end&&!e.currentTarget.paused)e.currentTarget.pause()}}/>}
  {!!media&&!busy&&<button className="button secondary" type="button" onClick={()=>void analyse()}>{picks.length?'Scan again':'Find shorts'}</button>}
  {scan&&<div role="status"><span>{scan.label}. Keep PitchCut open.</span><progress aria-label="Scan progress" max={100} value={scan.percent}/><button className="button ghost" type="button" onClick={()=>controller.current?.abort()}>Cancel scan</button></div>}
  {note&&<p role="status">{note}</p>}
  {error&&<p className="status-message error" role="alert">{error}</p>}
  {picks.length>0&&<ol className="pc-shorts-list">{picks.map((m,i)=><li key={i}><button type="button" className="button secondary" aria-pressed={selected===i} disabled={busy} onClick={()=>select(i)}><strong>Short {i+1}</strong><span>{m.label} · {formatTime(m.start)} to {formatTime(m.end)}</span></button></li>)}</ol>}
  {!!draft&&<div className="pc-shorts-edit">
   {draft.excerpt&&<p><strong>Suggested transcript:</strong> {draft.excerpt}</p>}
   <div className="pc-shorts-times">
    <label>Start (seconds)<input type="number" min={0} max={media?.duration} step=".1" value={Number(draft.start.toFixed(2))} disabled={busy} onChange={e=>adjust('start',e.currentTarget.valueAsNumber)}/></label>
    <label>End (seconds)<input type="number" min={0} max={media?.duration} step=".1" value={Number(draft.end.toFixed(2))} disabled={busy} onChange={e=>adjust('end',e.currentTarget.valueAsNumber)}/></label>
   </div>
   {!playable&&<p>Choose a cut between 1 and 60 seconds.</p>}
   <label className="pc-shorts-fit"><input type="checkbox" checked={fit} onChange={e=>setFit(e.target.checked)} disabled={busy}/>Fill vertical frame (crops edges)</label>
   <div className="pc-shorts-actions"><button className="button secondary" type="button" disabled={!playable||busy} onClick={preview}>Play cut</button><button className="button primary" type="button" disabled={!playable||busy} onClick={()=>void save()}>Export this short</button></div>
   {outputs[selected]&&<p role="status">{outputs[selected].saved?'Last export saved to Library → Finished videos.':'Library save failed. Download the last export before closing.'} <VideoDownload href={outputs[selected].url} download={outputs[selected].name}>Download MP4</VideoDownload></p>}{outputs[selected]&&<SaveToPhotos blob={outputs[selected].blob} name={outputs[selected].name} disabled={busy}/>}
  </div>}
 </section>{render&&<VideoTransfer label={render.finishing?'Saving your short…':'Exporting 1080p short…'} percent={render.percent} eta={render.eta} layout="bar" onCancel={render.finishing?undefined:()=>controller.current?.abort()}/>}</div>
}
