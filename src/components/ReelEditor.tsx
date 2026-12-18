import ReelTransitionPicker from './ReelTransitionPicker'
import {reelTextStyle,reelTextSizeMin,reelTextSizeMax,reelCaptionLook,reelTreatments,type ReelCaptionLook,type ReelTreatment} from '../lib/reel-text-style'
import {spokenCaptionWords} from '../lib/reel-karaoke'
import {normalizeTransition,type ReelTransition,type SavedTransition} from '../lib/reel-transitions'
import {createBufferedPreview, withinBufferedPreviewLimit, withinExtendedPreviewBudget,type PreviewTrack, type PreviewOutput} from '../lib/reel-buffered-preview'
import {createReelPreviewAudio} from '../lib/reel-preview-audio'
import VideoTransfer,{VideoDownload} from './VideoTransfer'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent, ReactNode, CSSProperties } from 'react'
import { ArrowLeft, AudioLines, ChevronLeft, ChevronRight, Captions, Check, Crop, Diamond, Download, Droplet, Eraser, Film, Gauge, Layers2, Move, Music2, Pause, Play, Plus, RotateCw, Scissors, SkipBack, SlidersHorizontal, Square, Volume2, X } from 'lucide-react'
import {archiveReel,readReelArchive} from '../lib/reel-archive'
import SaveToPhotos from './SaveToPhotos'
import {cleanOverlayMask,type CleanupBox} from '../lib/overlay-cleanup'
import OverlayCutoutPreview from './OverlayCutoutPreview'
import ReelTimeline, { timelineSpans, type ReelTrack } from './ReelTimeline'
import { initialRepair, type ReelRepair, renderReel, mixReelCaptionAudio, reelExportGuard, reelExportPresets, type ReelExportPreset, type ReelRenderProgress, extractReelAudio, extractLongPreviewAudio, type DetachedAudio, overlayBox, overlayPosition, reelFormats, defaultClipEdit, type ReelClipEdit, type ReelFormat, type ReelLayout, type ReelMusic, type ReelText, type ReelMask, type ReelMedia } from '../lib/reel-edit'
import { loadReelDraft, saveReelDraft, type ReelDraftData } from '../lib/reel-draft'
import { renderVideo, type Caption } from '../lib/video'
import type { FinishedVideo, SaveFinished } from '../lib/finished-videos'
import {PHOTO_DEFAULT_SECONDS,photoAsReelClip} from '../lib/reel-photo'
import './ReelEditor.css'

type EditorLayout=ReelLayout & {cleanup?:CleanupBox[]}
type Asset = ReelMedia & { id:string; sourceId:string; name:string; url:string }
const mainMediaAccept='image/*,video/*'
const isPhotoFile=(f:File)=>/^image\//i.test(f.type)||(!/^video\//i.test(f.type)&&/\.(avif|bmp|gif|heic|heif|jpe?g|png|tiff?|webp)$/i.test(f.name))
const appleTouch=()=>/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.maxTouchPoints>1&&/Mac/.test(navigator.platform))
const initial: EditorLayout={x:.95,y:.97,size:.65,start:0,mainVolume:.65,overlayVolume:1}
const getAsset=(file:File)=>new Promise<Asset>((resolve,reject)=>{
  const url=URL.createObjectURL(file), el=document.createElement('video')
  el.preload='metadata';el.playsInline=true;el.muted=true
  const end=(error?:string)=>{
    clearTimeout(timeout)
    el.onloadedmetadata=null; el.onerror=null
    const {duration,videoWidth:width,videoHeight:height}=el
    el.removeAttribute('src');el.load()
    if(error||!Number.isFinite(duration)||duration<.1||!width||!height){URL.revokeObjectURL(url);reject(new Error(error||'Could not read '+file.name+'.'));return}
    const id=crypto.randomUUID()
    resolve({blob:file,duration,width,height,id,sourceId:id,name:file.name,url})
  }
  const timeout=window.setTimeout(()=>end('Could not read '+file.name+' in time. Open the clip in Photos and make sure it plays fully, then try importing it again.'),30000)
  el.onloadedmetadata=()=>end()
  el.onerror=()=>end('Could not open '+file.name+'. Try another playable video from Photo Library.')
  el.src=url
})
const readMusic=(file:File)=>new Promise<number>((resolve,reject)=>{
  const el=document.createElement('audio'), url=URL.createObjectURL(file)
  el.preload='metadata'
  const end=()=>{const d=el.duration;clearTimeout(timer);el.onloadedmetadata=null;el.onerror=null;el.removeAttribute('src');el.load();URL.revokeObjectURL(url);if(Number.isFinite(d)&&d>.1)resolve(d);else reject(new Error('Could not read this audio. Try an MP3, WAV or M4A.'))}
  const timer=window.setTimeout(end,12000)
  el.onloadedmetadata=end;el.onerror=end;el.src=url
})
const clamp=(n:number)=>Math.max(0,Math.min(1,n))
export default function ReelEditor({onFinished,onBusy,onBack,blocked,visible,openProject,onProjectHandled,cleanedSource,onCleanedHandled}:{onFinished:SaveFinished;onBusy:(busy:boolean)=>void;onBack:()=>void;blocked:boolean;visible:boolean;openProject:string;onProjectHandled:()=>void;cleanedSource?:FinishedVideo|null;onCleanedHandled?:()=>void}){
  const [main,setMain]=useState<Asset[]>([]), [overlay,setOverlay]=useState<Asset|null>(null)
  const [selected,setSelected]=useState('')
  const [music,setMusic]=useState<ReelDraftData['music']>(null)
  const [extracted,setExtracted]=useState<DetachedAudio[]>([])
  const [audioSelection,setAudioSelection]=useState('')
  const [audioUrls,setAudioUrls]=useState<Record<string,string>>({})
  const audioEls=useRef<Record<string,HTMLAudioElement>>({})
  const selectedAudio=extracted.find(a=>a.id===audioSelection)??extracted[0]
  const detached=(id:string|undefined)=>!!id&&extracted.some(a=>a.fromClipId===id)
  const [titles,setTitles]=useState<ReelText[]>([]),[activeTitle,setActiveTitle]=useState(0)
  const [captionLook,setCaptionLook]=useState<ReelCaptionLook>({})
  const [colourTray,setColourTray]=useState<{index:number}|null>(null)
  const [track,setTrack]=useState<ReelTrack>('main'),[tool,setTool]=useState(''),[playing,setPlaying]=useState(false)
  const [showOutput,setShowOutput]=useState(false), [at,setAt]=useState(0)
  const mainInput=useRef<HTMLInputElement>(null), overlayInput=useRef<HTMLInputElement>(null),musicInput=useRef<HTMLInputElement>(null)
  const delivering=useRef(new WeakSet<HTMLInputElement>())
  const directVideoPicker=appleTouch()
  const mobileExport=directVideoPicker||/Android|Mobile/i.test(navigator.userAgent)
  const overlayVideo=useRef<HTMLVideoElement>(null), musicAudio=useRef<HTMLAudioElement>(null);
  const seekAfterMount=useRef<number|null>(null)
  const boundaryHandoff=useRef<string|null>(null)
  const [playhead,setPlayhead]=useState(0), [captions,setCaptions]=useState<Caption[]>([])
  const [captioned,setCaptioned]=useState(false),[showDraftCaptions,setShowDraftCaptions]=useState(false)
  const outputVideo=useRef<HTMLVideoElement>(null), sourceVideo=useRef<HTMLVideoElement|null>(null)
  const [liveSlot,setLiveSlot]=useState(0)
  const previewSlots=useRef<(HTMLVideoElement|null)[]>([null,null])
  const prepared=useRef<{video:HTMLVideoElement;id:string;time:number}|null>(null)
  const priming=useRef(new WeakMap<HTMLVideoElement,string>())
  const [format,setFormat]=useState<ReelFormat>(()=>'9:16'), [fade,setFade]=useState(()=>true), [cutout,setCutout]=useState(false)
  const [layout,setLayout]=useState<EditorLayout>(initial), [status,setStatus]=useState(''), [error,setError]=useState('')
  const overlayOpacity=cutout?layout.cutoutOpacity??1:layout.opacity??1
  const [quality,setQuality]=useState<ReelExportPreset>('1080-30'), [showQuality,setShowQuality]=useState(false)
  const [exportProgress,setExportProgress]=useState<ReelRenderProgress|null>(null)
  const [rendered,setRendered]=useState<{url:string;name:string;saved:boolean;blob:Blob;preset:ReelExportPreset}|null>(null)
  const [reading,setReading]=useState(false)
  const [draftReady,setDraftReady]=useState(false), [draftState,setDraftState]=useState<'ok'|'saving'|'failed'|'unavailable'>('saving')
  const urls=useRef(new Set<string>())
  const job=useRef<AbortController|null>(null), imported=useRef(false)
  const cached=useRef<{id:string;mask:ReelMask}|null>(null)
  const maskTask=useRef<{id:string;ctrl:AbortController;promise:Promise<ReelMask>}|null>(null)
  const [previewMask,setPreviewMask]=useState<{id:string;mask:ReelMask;partial?:boolean}|null>(null)
  const [maskProgress,setMaskProgress]=useState<number|null>(null)
  const [maskError,setMaskError]=useState('')
  const [maskAttempt,setMaskAttempt]=useState(0)
  const resize=useRef<{x:number;y:number;size:number;width:number;height:number;cap:number;left:number;top:number}|null>(null)
  const drag=useRef<{x:number;y:number;left:number;top:number;dx:number;dy:number}|null>(null)
  const frame=useRef<HTMLDivElement>(null)
  const [titleFrameHeight,setTitleFrameHeight]=useState(0)
  const [centreGuides,setCentreGuides]=useState<{x:boolean;y:boolean}|null>(null)
  const titleGesture=useRef<{element:HTMLElement;index:number;points:Map<number,{x:number;y:number}>;sx:number;sy:number;w:number;h:number;x:number;y:number;size:number;distance:number;pinched:boolean;dirty:boolean}|null>(null)
  useLayoutEffect(()=>{
    const element=frame.current
    if(!element)return
    const measure=()=>setTitleFrameHeight(element.clientHeight)
    measure()
    const observer=new ResizeObserver(measure)
    observer.observe(element)
    return ()=>observer.disconnect()
  },[visible])
  const [w,h]=reelFormats[format]
  const active=main.find(x=>x.id===selected)||main[0]
  const selectedEdit=active ? active.edit??defaultClipEdit(active.duration) : null
  const [joins,setJoins]=useState<Record<string,SavedTransition>>({}),[selectedJoin,setSelectedJoin]=useState<number|null>(null)
  const joinKey=(left:{id:string},right:{id:string})=>JSON.stringify([left.id,right.id])
  const planFor=(clips:typeof main)=>clips.slice(1).map((clip,i)=>joins[joinKey(clips[i],clip)]??fade)
  const fadePlan=planFor(main)
  const spans=timelineSpans(main,fadePlan),total=spans.at(-1)?.end??0
  const currentSpan=spans.find(x=>x.clip.id===active?.id)
  const standbySpan=currentSpan?spans[spans.indexOf(currentSpan)+1]:undefined
  const standbyEdit=standbySpan?(standbySpan.clip.edit??defaultClipEdit(standbySpan.clip.duration)):undefined
  const standby=standbySpan&&!standbyEdit?.reverse&&!standbyEdit?.freeze?standbySpan.clip:undefined
  const standbyTime=standbyEdit?.from??0
  const overlapKind=currentSpan?normalizeTransition(fadePlan[spans.indexOf(currentSpan)]):'none'
  const blending=useRef<{out:HTMLVideoElement;into:HTMLVideoElement;id:string}|null>(null)
  const clearBlend=(keep?:HTMLVideoElement)=>{
    const opened=blending.current
    if(!opened)return
    blending.current=null
    if(opened.into!==keep)opened.into.pause()
    opened.out.style.opacity=keep===opened.into?'0':'1'
    opened.out.style.zIndex='0'
    opened.into.style.opacity=keep===opened.into?'1':'0'
    opened.into.style.zIndex='0'
    opened.into.style.removeProperty('clip-path')
    if(!keep&&!bufferActive.current)previewMixer().setLevel(opened.out,mainPreviewLevel(active))
    if(frame.current)frame.current.style.removeProperty('background-color')
  }
  useLayoutEffect(()=>{
    sourceVideo.current=previewSlots.current[liveSlot]
    const v=sourceVideo.current
    if(v&&active&&v.readyState>=1&&v.currentSrc===active.url){
      // A split may keep the same source URL, so loadedmetadata need not
      // fire again when choosing the other half or falling back at a join.
      const target=seekAfterMount.current
      if(target!==null){
        seekAfterMount.current=null
        if(Math.abs(v.currentTime-target)>.002)v.currentTime=target
        v.playbackRate=selectedEdit?.speed??1
        if(playing&&!selectedEdit?.reverse)void v.play().catch(()=>undefined)
      }
      if(boundaryHandoff.current===active.id)boundaryHandoff.current=null
    }
  },[liveSlot,active?.id])
  const primeStandby=(v:HTMLVideoElement|null,url:string,target:number)=>{
    if(!directVideoPicker||!v||v===sourceVideo.current||v.src!==url||v.readyState>=2||priming.current.get(v)===url)return
    // iOS may only preload metadata; a muted inline play prompts decoding.
    // Stop before showing this slot and restore the intended entry timestamp.
    priming.current.set(v,url);v.muted=true
    void v.play().then(()=>{
      if(v===sourceVideo.current||v.src!==url)return
      v.pause()
      if(Math.abs(v.currentTime-target)>.002)v.currentTime=target
      if(priming.current.get(v)===url)priming.current.delete(v)
    }).catch(()=>{if(priming.current.get(v)===url)priming.current.delete(v)})
  }
  useEffect(()=>{
    const v=previewSlots.current[1-liveSlot]
    if(!v||!standby||v.readyState<1||v.currentSrc!==standby.url)return
    v.muted=true;v.playbackRate=standbyEdit?.speed??1
    if(Math.abs(v.currentTime-standbyTime)>.002)v.currentTime=standbyTime
    prepared.current={video:v,id:standby.id,time:standbyTime}
    if(playing)primeStandby(v,standby.url,standbyTime)
  },[liveSlot,standby?.id,standby?.url,standbyTime,standbyEdit?.speed,playing])
  const overlayTrack=overlay?{name:overlay.name,start:Math.min(layout.start,Math.max(0,total-.03)),duration:Math.max(.1,Math.min((layout.overlayTo??overlay.duration)-(layout.overlayFrom??0),total-layout.start))}:null
  const offset=Math.max(0,at-(overlayTrack?.start??0))
  const motionTime=Math.max(0,Math.round(offset*30)/30)
  const point=(layout.motion??[]).find(p=>p.t===motionTime)
  const motionAvailable=!!overlayTrack&&at>=overlayTrack.start-.001&&at<=overlayTrack.start+overlayTrack.duration+.001
  const position=overlayPosition(layout,offset)
  const box=overlay?overlayBox(w,h,overlay.width/overlay.height,{...layout,...position}):null
  const musicTrack=music?{name:music.name,start:Math.min(music.start,Math.max(0,total-.03)),duration:Math.max(.1,Math.min(music.to-music.from,total-music.start))}:null
  const musicUrl=useRef<string|null>(null)
  const [trackMusicUrl,setTrackMusicUrl]=useState('')
  const invalidate=(keepCaptions=false)=>{if(rendered){URL.revokeObjectURL(rendered.url);urls.current.delete(rendered.url);setRendered(null)}if(!keepCaptions)setCaptions([]);setCaptioned(false);setShowOutput(false)}
  const switching=useRef(false)
  const writes=useRef<Promise<void>>(Promise.resolve())
  const saveActive=(d:ReelDraftData)=>{
    const pending=writes.current.catch(()=>undefined).then(()=>saveReelDraft(d))
    writes.current=pending
    return pending
  }
  const emptyDraft=():ReelDraftData=>({main:[],overlay:null,music:null,extracted:[],selected:'',format:'9:16',fade:true,cutout:false,layout:initial,titles:[],captions:[]})
  const snapshot=():ReelDraftData=>{
    const strip=({id,sourceId,name,duration,width,height,edit,blob}:Asset)=>({id,sourceId,name,duration,width,height,edit,blob})
    return {main:main.map(strip),overlay:overlay?strip(overlay):null,music,extracted,selected,format,fade,joins,cutout,layout,titles,captions,captionLook}
  }
  const replaceDraft=(d:ReelDraftData)=>{
    stopPlayback()
    invalidate()
    cached.current=null
    maskTask.current?.ctrl.abort()
    setPreviewMask(null)
    setMaskError('')
    for(const url of urls.current)URL.revokeObjectURL(url)
    urls.current.clear()
    musicUrl.current=null
    const reopen=(c:ReelDraftData['main'][number]):Asset=>{const url=URL.createObjectURL(c.blob);urls.current.add(url);return {...c,url}}
    setMain(d.main.map(reopen));setOverlay(d.overlay?reopen(d.overlay):null);setMusic(d.music)
    setTitles(d.titles??[]);setCaptions(d.captions??[]);setCaptionLook(d.captionLook??{});setSelected(d.selected);setFormat(d.format);setFade(d.fade);setJoins(d.joins??{});setSelectedJoin(null);setCutout(d.cutout);setLayout(d.layout)
    const saved=d.extracted??[], refs:Record<string,string>={}
    for(const audio of saved){if(!refs[audio.sourceId]){const url=URL.createObjectURL(audio.blob);urls.current.add(url);refs[audio.sourceId]=url}}
    setAudioUrls(refs);setExtracted(saved);setAudioSelection(saved[0]?.id??'')
    if(d.music){const url=URL.createObjectURL(d.music.blob);musicUrl.current=url;urls.current.add(url);setTrackMusicUrl(url)}
    else setTrackMusicUrl('')
    setTrack('main');setTool('');setAt(0);setPlayhead(0);setActiveTitle(0);setCleanupMode(false);setCleanupBox(null)
    seekAfterMount.current=null
  }
  useEffect(()=>{
    const here=urls.current
    let active=true
    void loadReelDraft().then(d=>{
      if(!active||!d)return
      replaceDraft(d)
    }).catch(()=>{if(active)setDraftState('unavailable')}).finally(()=>{if(active)setDraftReady(true)})
    return ()=>{active=false;job.current?.abort();for(const url of here)URL.revokeObjectURL(url);here.clear()}
  },[])
  useEffect(()=>{
    if(!draftReady||draftState==='unavailable')return
    let live=true
    setDraftState('saving')
    const timer=window.setTimeout(()=>{
      if(!live||switching.current)return
      void saveActive(snapshot())
        .then(()=>{if(live)setDraftState('ok')}).catch(()=>{if(live)setDraftState('failed')})
    },280)
    return ()=>{live=false;clearTimeout(timer)}
  // Save project data only; changing the save badge does not resave it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[draftReady,main,overlay,music,extracted,selected,format,fade,joins,cutout,layout,titles,captions,captionLook])
  const [maskStage,setMaskStage]=useState<'reading'|'loading'|'processing'>('reading')
  const requestMask=useCallback((clip:Asset):Promise<ReelMask>=>{
    if(cached.current?.id===clip.id)return Promise.resolve(cached.current.mask)
    if(maskTask.current?.id===clip.id&&!maskTask.current.ctrl.signal.aborted)return maskTask.current.promise
    maskTask.current?.ctrl.abort()
    const ctrl=new AbortController()
    setMaskError('');setMaskProgress(0);setMaskStage('reading')
    const promise=import('../lib/person-cutout').then(({buildPersonMask})=>buildPersonMask(clip.blob,clip.duration,n=>{
      if(!ctrl.signal.aborted)setMaskProgress(previous=>{const next=Math.round(n*100);return next===100||previous===null||next-previous>=5?next:previous})
    },ctrl.signal,stage=>{if(!ctrl.signal.aborted)setMaskStage(stage)},partial=>{if(!ctrl.signal.aborted)setPreviewMask({id:clip.id,mask:partial,partial:true})})).then(mask=>{
      if(!ctrl.signal.aborted){const entry={id:clip.id,mask};cached.current=entry;setPreviewMask(entry)}
      return mask
    }).catch(err=>{
      if(!ctrl.signal.aborted){setPreviewMask(previous=>previous?.id===clip.id?null:previous);setMaskError(err instanceof Error?err.message:'Background removal did not finish.')}
      throw err
    }).finally(()=>{
      if(maskTask.current?.ctrl===ctrl){maskTask.current=null;if(!ctrl.signal.aborted)setMaskProgress(null)}
    })
    maskTask.current={id:clip.id,ctrl,promise}
    return promise
  },[])
  useEffect(()=>{
    if(!cutout||!overlay||!visible){
      if(maskTask.current){maskTask.current.ctrl.abort();maskTask.current=null}
      setMaskProgress(null);setMaskError('');return
    }
    const cachedMask=cached.current
    if(cachedMask?.id===overlay.id)setPreviewMask(cachedMask)
    else{setPreviewMask(null);void requestMask(overlay).catch(()=>undefined)}
    return ()=>{if(maskTask.current?.id===overlay.id){maskTask.current.ctrl.abort();maskTask.current=null}}
  },[cutout,overlay,visible,maskAttempt,requestMask])
  const [cleanupMode,setCleanupMode]=useState(false)
  const [cleanupBox,setCleanupBox]=useState<CleanupBox|null>(null)
  const stroke=useRef<{x:number;y:number;id:number}|null>(null)
  const rawMask=cutout&&previewMask?.id===overlay?.id?previewMask?.mask:undefined
  const partialMask=!!(rawMask&&previewMask?.partial)
  const polishedMask=useMemo(()=>rawMask?cleanOverlayMask(rawMask,layout.cleanup):undefined,[rawMask,layout.cleanup])
  const update=(patch:Partial<EditorLayout>)=>{invalidate();setLayout(v=>({...v,...patch}))}
  const markPosition=(patch:{x?:number;y?:number}={})=>{
    if(!motionAvailable||(!point&&(layout.motion?.length??0)>=12))return
    update({motion:[...(layout.motion??[]).filter(p=>p.t!==motionTime),{t:motionTime,x:patch.x??point?.x??position.x,y:patch.y??point?.y??position.y}].sort((a,b)=>a.t-b.t)})
  }
  const add=async(files:File[],isOverlay:boolean)=>{
    if(imported.current||blocked||status||!files.length)return
    if(!isOverlay&&main.length+files.length>10){setError('Add up to 10 main clips.');return}
    const includesPhotos=!isOverlay&&files.some(isPhotoFile)
    setError('');setNotice('');imported.current=true;setReading(true);if(includesPhotos)onBusy(true)
    const ready:Asset[]=[]
    try{
      for(const file of files){
        const isPhoto=!isOverlay&&isPhotoFile(file)
        const asset=await getAsset(isPhoto?await photoAsReelClip(file):file)
        if(isPhoto)asset.edit={...defaultClipEdit(asset.duration),to:Math.min(PHOTO_DEFAULT_SECONDS,asset.duration)}
        urls.current.add(asset.url);ready.push(asset)
      }
      invalidate()
      if(isOverlay){
        if(overlay){URL.revokeObjectURL(overlay.url);urls.current.delete(overlay.url)}
        cached.current=null;setCutout(false);setOverlay(ready[0]);setTrack('overlay');setTool('position');setLayout(v=>({...v,overlayFrom:0,overlayTo:ready[0].duration,motion:undefined,opacity:1,cutoutOpacity:undefined,cleanup:undefined}))
      }else{setMain(v=>[...v,...ready]);if(!selected)setSelected(ready[0].id);setTrack('main');setTool('');if(includesPhotos)setNotice('Photos start at 3 seconds. Select a photo and use Trim to change its duration.')}
    }catch(e){for(const asset of ready){URL.revokeObjectURL(asset.url);urls.current.delete(asset.url)}setError(e instanceof Error?e.message:'Could not read the selected clips.')}
    finally{imported.current=false;setReading(false);if(includesPhotos)onBusy(false)}
  }
  const addMusic=async(file:File)=>{
    if(imported.current||blocked||status)return
    imported.current=true;setReading(true);setError('')
    try{const duration=await readMusic(file);invalidate();if(musicUrl.current){URL.revokeObjectURL(musicUrl.current);urls.current.delete(musicUrl.current)};const url=URL.createObjectURL(file);musicUrl.current=url;urls.current.add(url);setTrackMusicUrl(url);setMusic({name:file.name,sourceId:crypto.randomUUID(),blob:file,duration,from:0,to:duration,start:0,volume:.18});setTrack('music');setTool('volume')}
    catch(e){setError(e instanceof Error?e.message:'Could not add music.')}
    finally{imported.current=false;setReading(false)}
  }
  const updateMusic=(patch:Partial<ReelMusic>)=>{invalidate();setMusic(v=>v?{...v,...patch}:v)}
  const move=(index:number,delta:number)=>{
    invalidate();setMain(items=>{const next=[...items];[next[index],next[index+delta]]=[next[index+delta],next[index]];return next})
  }
  const editClip=(patch:Partial<ReelClipEdit>)=>{
    if(!active||!selectedEdit)return
    invalidate();setMain(list=>list.map(clip=>clip.id===active.id?{...clip,edit:{...selectedEdit,...patch}}:clip))
  }
  const addPart=(split:boolean)=>{
    if(!active||!selectedEdit||main.length>=10)return
    if(split&&(playhead<=selectedEdit.from+.09||playhead>=selectedEdit.to-.09))return
    const index=main.indexOf(active), right={...active,id:crypto.randomUUID(),url:URL.createObjectURL(active.blob), edit:split?{...selectedEdit,from:playhead}:selectedEdit}
    urls.current.add(right.url);invalidate()
    if(split){
      const following=main[index+1]
      setJoins(old=>{
        const next={...old,[joinKey(active,right)]:false}
        if(following){
          const before=joinKey(active,following)
          if(Object.hasOwn(old,before)){next[joinKey(right,following)]=old[before];delete next[before]}
        }
        return next
      })
    }
    setMain(list=>[...list.slice(0,index),split?{...active,edit:{...selectedEdit,to:playhead}}:active,right,...list.slice(index+1)])
    setSelected(right.id);setPlayhead(right.edit.from)
  }
  const freezeAt=()=>{
    if(!active||!selectedEdit||selectedEdit.freeze||selectedEdit.reverse||main.length>8)return
    const index=main.indexOf(active),a=selectedEdit.from,b=selectedEdit.to,t=Math.max(a+.06,Math.min(b-.06,playhead))
    if(!(a<t&&t<b))return
    const copy=(edit:ReelClipEdit,name=active.name):Asset=>{
      const url=URL.createObjectURL(active.blob);urls.current.add(url)
      return {...active,id:crypto.randomUUID(),name,url,edit}
    }
    const hold=copy({...selectedEdit,from:t,to:Math.min(active.duration,t+.09),speed:1,reverse:false,freeze:1},'Freeze frame')
    const right=copy({...selectedEdit,from:t})
    stopPlayback();invalidate();setMain(list=>[...list.slice(0,index),{...active,edit:{...selectedEdit,to:t}},hold,right,...list.slice(index+1)])
    setSelected(hold.id);setPlayhead(t);setAt(spans[index].start+(t-a)/selectedEdit.speed)
  }
  const newTitle=()=>{
    if(!main.length||titles.length>=8)return
    const start=Math.min(at,Math.max(0,total-.2))
    stopPlayback();invalidate(true);setTitles(items=>[...items,{text:'',start,end:Math.min(total,start+3),position:'top',size:.052}])
    setActiveTitle(titles.length);setTrack('captions');setTool('text')
  }
  const patchTitle=(index:number,patch:Partial<ReelText>)=>setTitles(list=>list.map((x,i)=>i===index?{...x,...patch}:x))
  const editTitle=(patch:Partial<ReelText>)=>{invalidate(true);patchTitle(activeTitle,patch)}
  const titleDown=(e:PointerEvent<HTMLElement>,index:number)=>{
    const caption=index===-1
    if(disabled||playing||e.button!==0||(!caption&&!titles[index]))return
    const point={x:e.clientX,y:e.clientY},g=titleGesture.current
    if(g){
      if(g.index!==index||e.pointerType!=='touch'||g.points.size!==1||g.points.has(e.pointerId))return
      e.preventDefault();e.stopPropagation()
      const first=g.points.values().next().value!
      g.points.set(e.pointerId,point)
      g.distance=Math.max(8,Math.hypot(first.x-point.x,first.y-point.y))
      setCentreGuides(null)
      g.size=(caption?reelCaptionLook(captionLook):reelTextStyle(titles[index])).size;g.pinched=true
    }else{
      const box=frame.current?.getBoundingClientRect()
      if(!box||box.width<1||box.height<1)return
      e.preventDefault();e.stopPropagation()
      if(!caption)setActiveTitle(index)
      setTrack('captions');setTool(caption?'caption-placement':'text')
      const {x,y,size}=caption?reelCaptionLook(captionLook):reelTextStyle(titles[index])
      titleGesture.current={element:e.currentTarget,index,points:new Map([[e.pointerId,point]]),sx:point.x,sy:point.y,w:box.width,h:box.height,x,y,size,distance:0,pinched:false,dirty:false}
    }
    ;(caption?frame.current:e.currentTarget)?.setPointerCapture(e.pointerId)
  }
  const titleMove=(e:PointerEvent<HTMLElement>)=>{
    const g=titleGesture.current
    if(!g?.points.has(e.pointerId))return
    e.preventDefault();e.stopPropagation()
    g.points.set(e.pointerId,{x:e.clientX,y:e.clientY})
    const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n))
    const changed=()=>{if(!g.dirty){g.dirty=true;invalidate(true)}}
    const apply=(patch:{x?:number;y?:number;size?:number})=>g.index===-1?setCaptionLook(old=>({...old,...patch})):patchTitle(g.index,patch)
    if(g.points.size===2){
      const [a,b]=[...g.points.values()]
      changed()
      apply({size:clamp(g.size*Math.hypot(a.x-b.x,a.y-b.y)/g.distance,reelTextSizeMin,reelTextSizeMax)})
    }else if(!g.pinched){
      const dx=e.clientX-g.sx,dy=e.clientY-g.sy
      if(Math.abs(dx)+Math.abs(dy)<1)return
      changed()
      const isCaption=g.index===-1
      const rect=frame.current?.getBoundingClientRect()
      const w=rect?.width||g.w,h=rect?.height||g.h
      const halfH=g.element.getBoundingClientRect().height/(2*h)
      const x=clamp(g.x+dx/g.w,isCaption?.10:.02,isCaption?.90:.98)
      const y=clamp(g.y+dy/g.h,isCaption?.15:.01,isCaption?.98:.95)
      // Text is anchored at the top; captions are anchored at the bottom.
      const centreY=.5+(isCaption?halfH:-halfH)
      const snapX=Math.abs(x-.5)*w<=6
      const snapY=Math.abs(y-centreY)*h<=6
      setCentreGuides(previous=>previous?.x===snapX&&previous?.y===snapY?previous:{x:snapX,y:snapY})
      apply({x:snapX?.5:x,y:snapY?centreY:y})
    }
  }
  const titleEnd=(e:PointerEvent<HTMLElement>)=>{
    const g=titleGesture.current;if(!g?.points.delete(e.pointerId))return
    if(!g.points.size){
      titleGesture.current=null
      setCentreGuides(null)
      if(e.type==='pointerup'&&!g.dirty&&!g.pinched)setColourTray({index:g.index})
    }
  }
  const captionStyle=reelCaptionLook(captionLook)
  const editCaptionLook=(patch:Partial<ReelCaptionLook>)=>{setCaptionLook(v=>({...v,...patch}));if(!showOutput)invalidate(true)}
  const trayTitle=colourTray&&colourTray.index>=0?titles[colourTray.index]:null
  const trayCaption=colourTray?.index===-1
  const trayLook=trayTitle?reelTextStyle(trayTitle):captionStyle
  const trayColour=trayLook.color
  const captionColourMixed=trayCaption&&captionStyle.color!==captionStyle.highlight
  const setTrayColour=(color:string)=>{
    if(trayCaption)editCaptionLook({color,highlight:color})
    else if(trayTitle)editTitle({color})
  }
  const colourSwatches=[['White','#ffffff'],['Black','#000000'],['Yellow','#ffd700'],['Blue','#35a4ff'],['Pink','#ff62a5']] as const
  const captionControls=()=> <div className="reel-caption-style-controls">
    <label>Caption style<select disabled={disabled} value={captionStyle.look} onChange={e=>editCaptionLook({look:e.target.value as ReelTreatment})}>{reelTreatments.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
    <label>Caption colour<input type="color" className="reel-title-colour" disabled={disabled} value={captionStyle.color} onChange={e=>editCaptionLook({color:e.target.value,highlight:e.target.value})}/></label>
  </div>
  const remove=(item:Asset, isOverlay:boolean)=>{
    invalidate();URL.revokeObjectURL(item.url);urls.current.delete(item.url)
    if(isOverlay){setOverlay(null);cached.current=null}else setMain(v=>v.filter(x=>x.id!==item.id))
  }
  const startDrag=(e:PointerEvent<HTMLDivElement>)=>{
    if(status||!overlay||!box||!frame.current)return
    if(track!=='overlay'){stopPlayback();setTrack('overlay');setTool('position')}
    if(layout.motion?.length){setNotice('Use Keyframes to move an animated overlay.');return}
    const b=frame.current.getBoundingClientRect()
    drag.current={x:e.clientX,y:e.clientY,left:layout.x,top:layout.y,dx:b.width*(1-box.w/w),dy:b.height*(1-box.h/h)}
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const moveDrag=(e:PointerEvent<HTMLDivElement>)=>{
    const d=drag.current
    if(d)update({x:d.dx>0?clamp(d.left+(e.clientX-d.x)/d.dx):d.left,y:d.dy>0?clamp(d.top+(e.clientY-d.y)/d.dy):d.top})
  }
  const startResize=(e:PointerEvent<HTMLButtonElement>)=>{
    if(disabled||!frame.current||!overlay||!box)return
    e.stopPropagation();e.preventDefault()
    const f=frame.current.getBoundingClientRect()
    const aspect=overlay.width/overlay.height
    resize.current={x:e.clientX,y:e.clientY,size:box.w/w,width:f.width,height:f.width/aspect,cap:Math.min(1,h*aspect/w),left:box.x/w,top:box.y/h}
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const moveResize=(e:PointerEvent<HTMLButtonElement>)=>{
    const r=resize.current
    if(!r)return
    e.stopPropagation()
    const dx=(e.clientX-r.x)/r.width,dy=(e.clientY-r.y)/r.height
    const delta=Math.abs(dx)>Math.abs(dy)?dx:dy
    const size=Math.max(.15,Math.min(Math.max(.15,r.cap),r.size+delta))
    if(!overlay||layout.motion?.length){update({size});return}
    const next=overlayBox(w,h,overlay.width/overlay.height,{...layout,size})
    update({size,x:clamp(r.left/Math.max(.001,1-next.w/w)),y:clamp(r.top/Math.max(.001,1-next.h/h))})
  }
  const extract=async(fromOverlay:boolean)=>{
    const clip=fromOverlay?overlay:active
    if(!clip||job.current||blocked||extracted.length>=5||detached(clip.id))return
    const e=fromOverlay?{...defaultClipEdit(clip.duration),from:layout.overlayFrom??0,to:layout.overlayTo??clip.duration,denoise:layout.overlayDenoise}:clip.edit??defaultClipEdit(clip.duration)
    if(e.freeze||((e.to-e.from)/e.speed)>60){setError('Choose an audio section no longer than 60 seconds.');return}
    stopPlayback();setError('');setStatus('Opening audio tools…')
    const ctrl=new AbortController();job.current=ctrl;onBusy(true)
    try{
      const blob=await extractReelAudio(clip,e,setStatus)
      if(ctrl.signal.aborted)return
      const id=crypto.randomUUID(),name=clip.name.replace(/\.[^.]+$/,'')+' audio'
      const duration=await readMusic(new File([blob],name+'.wav',{type:'audio/wav'}))
      if(ctrl.signal.aborted)return
      const start=fromOverlay?(overlayTrack?.start??0):spans.find(s=>s.clip.id===clip.id)?.start??0
      const asset:DetachedAudio={id,sourceId:id,fromClipId:clip.id,sourceVolume:1,name,blob,duration,from:0,to:duration,start,volume:fromOverlay?layout.overlayVolume??1:e.volume*(overlay?layout.mainVolume:1)}
      const url=URL.createObjectURL(blob);urls.current.add(url)
      setAudioUrls(a=>({...a,[id]:url}));setExtracted(a=>[...a,asset]);invalidate();setAudioSelection(id);setTrack('audio');setTool('volume')
      setNotice('Audio extracted. The original track is muted while the extracted copy is in the Reel.')
    }catch(e){setError(e instanceof Error?e.message:'Could not extract audio.')}
    finally{job.current=null;onBusy(false);setStatus('')}
  }
  const editAudio=(patch:Partial<DetachedAudio>)=>{if(!selectedAudio)return;invalidate();setExtracted(items=>items.map(a=>a.id===selectedAudio.id?{...a,...patch}:a))}
  const duplicateAudio=()=>{
    if(!selectedAudio||extracted.length>=5)return
    const len=selectedAudio.to-selectedAudio.from
    const start=Math.max(0,Math.min(total-len,Math.max(at,selectedAudio.start+len)))
    const next={...selectedAudio,id:crypto.randomUUID(),name:selectedAudio.name+' copy',start}
    invalidate();setExtracted(a=>[...a,next]);setAudioSelection(next.id);setTool('trim')
  }
  const removeAudio=()=>{
    if(!selectedAudio)return
    stopPlayback();invalidate()
    const next=extracted.filter(a=>a.id!==selectedAudio.id)
    if(!next.some(a=>a.sourceId===selectedAudio.sourceId)){
      const url=audioUrls[selectedAudio.sourceId]
      if(url){URL.revokeObjectURL(url);urls.current.delete(url)}
      setAudioUrls(a=>{const old={...a};delete old[selectedAudio.sourceId];return old})
    }
    setExtracted(next);setAudioSelection(next[0]?.id??'');if(!next.length){setTrack('main');setTool('')}
  }
  const render=async()=>{
    if(job.current||blocked||reading||!main.length)return
    if(bufferLoading.current){setNotice('Wait for the audio preview to finish preparing, then export.');return}
    const restriction=reelExportGuard(quality,main,overlay,mobileExport)
    if(restriction){setError(restriction);setShowQuality(true);return}
    setShowQuality(false)
    stopPlayback()
    const ctrl=new AbortController()
    setExportProgress({phase:'preparing',percent:0})
    const updateExport=(next:ReelRenderProgress)=>setExportProgress(old=>({...next,percent:Math.max(old?.percent??0,next.percent??0)}))
    job.current=ctrl;onBusy(true);setError('');invalidate(true);setStatus('Opening video editor…')
    try{
      let mask:ReelMask|null=null
      if(overlay&&cutout){
        setStatus('Preparing overlay cutout.')
        const abortMask=()=>maskTask.current?.ctrl.abort()
        ctrl.signal.addEventListener('abort',abortMask,{once:true})
        try{const raw=await requestMask(overlay);mask=raw===rawMask&&polishedMask?polishedMask:cleanOverlayMask(raw,layout.cleanup)}
        finally{ctrl.signal.removeEventListener('abort',abortMask)}
      }
      if(ctrl.signal.aborted)throw new DOMException('Cancelled','AbortError')
      const audible=main.map(c=>detached(c.id)?{...c,edit:{...(c.edit??defaultClipEdit(c.duration)),volume:0}}:c)
      const finalLayout={...layout,opacity:overlayOpacity,...(detached(overlay?.id)?{overlayVolume:0}:{})}
      const blob=await renderReel(audible,overlay,mask,format,fadePlan,finalLayout,setStatus,music,titles,extracted,quality,updateExport,ctrl.signal,captions,captionLook)
      ctrl.signal.throwIfAborted()
      const name='PitchCut Reel '+new Date().toISOString().slice(0,19).replace(/[T:]/g,'-')+'.mp4'
      const saved=await onFinished(blob,name,'Reel Edit')
      setExportProgress({phase:'finishing',percent:100})
      await new Promise(resolve=>setTimeout(resolve,140))
      const url=URL.createObjectURL(blob);urls.current.add(url)
      setRendered({url,name,saved,blob,preset:quality});setCaptioned(captions.some(c=>c.text.trim()));setShowDraftCaptions(false);setShowOutput(true)
    }catch(e){setError(ctrl.signal.aborted?'Export cancelled. Your edit is unchanged.':e instanceof Error?e.message:'Could not make the Reel.')}
    finally{job.current=null;onBusy(false);setStatus('');setExportProgress(null)}
  }
  const openDraftCaptions=()=>{
    if(disabled||!main.length)return
    stopPlayback();setShowQuality(false);setError('')
    if(rendered)setShowOutput(true)
    else setShowDraftCaptions(true)
  }
  const addManualCaption=()=>{
    const start=Math.max(0,Math.min(at,total-.1))
    invalidate(true)
    setCaptions(old=>[...old,{id:crypto.randomUUID(),text:'',start,end:Math.min(total,start+3),timing:'output'}])
  }
  const prepareDraftCaptions=async()=>{
    if(job.current||blocked||reading||!main.length)return
    if(bufferLoading.current){setError('Wait for the audio preview to finish preparing, then try again.');return}
    const restriction=reelExportGuard(quality,main,overlay,mobileExport)
    if(restriction){setError(restriction);return}
    if(total>180){setError('Trim this Reel to three minutes or less for synced captions.');return}
    stopPlayback()
    const ctrl=new AbortController()
    job.current=ctrl;onBusy(true);setError('');setStatus('Preparing caption audio.')
    try{
      const audible=main.map(c=>detached(c.id)?{...c,edit:{...(c.edit??defaultClipEdit(c.duration)),volume:0}}:c)
      const finalLayout={...layout,...(detached(overlay?.id)?{overlayVolume:0}:{})}
      const audio=await mixReelCaptionAudio(audible,overlay,format,fadePlan,finalLayout,()=>setStatus('Preparing caption audio.'),music,titles,extracted,quality,ctrl.signal)
      ctrl.signal.throwIfAborted()
      const {makeCaptions,transcribeSamples}=await import('../lib/analysis')
      const data=await transcribeSamples(audio,(_pct,label)=>setStatus('Captions: '+label),ctrl.signal)
      ctrl.signal.throwIfAborted()
      const result=makeCaptions(data.words)
      if(!result.length)throw new Error('No clear words were found in this Reel.')
      setCaptions(result);setCaptioned(false)
    }catch(e){setError(ctrl.signal.aborted?'Captions cancelled. Your edit is unchanged.':e instanceof Error?e.message:'Could not make captions.')}
    finally{job.current=null;onBusy(false);setStatus('')}
  }
  const workOnCaptions=async(write:boolean)=>{
    if(job.current||blocked)return
    if(!rendered){setError('The finished copy is not ready. Export the video and try again.');return}
    // Generation reads the completed MP4 directly; only burning needs preview duration.
    const duration=outputVideo.current?.duration??NaN
    if(write&&(!Number.isFinite(duration)||duration<=0)){setError('The preview is still loading. Open the finished video, then try making the captioned copy again.');return}
    const ctrl=new AbortController()
    job.current=ctrl;onBusy(true);setError('');setStatus(write?'Adding captions to the MP4…':'Preparing caption audio…')
    if(write)setExportProgress({phase:'preparing',percent:0})
    try{
      const file=new File([rendered.blob],rendered.name,{type:'video/mp4'})
      if(!write){
        const {makeCaptions,transcribeMedia}=await import('../lib/analysis')
        const data=await transcribeMedia(file,(_pct,label)=>setStatus('Captions: '+label),ctrl.signal)
        const result=makeCaptions(data.words)
        if(!result.length)throw new Error('No clear words were found in the finished audio.')
        setCaptions(result)
      }else{
        const blob=await renderVideo({file,segments:[{id:'reel-full',enabled:true,start:0,end:duration}],captions,preserveDimensions:true,reelKaraokeAspect:w/h,reelKaraokeLook:captionLook,exportFps:reelExportPresets[rendered.preset].fps,signal:ctrl.signal,onProgress:(n,eta)=>setExportProgress({phase:'rendering',percent:Math.floor(n*100),etaSeconds:eta})})
        ctrl.signal.throwIfAborted();setExportProgress({phase:'finishing',percent:99})
        const name=rendered.name.replace(/\.mp4$/i,' with captions.mp4')
        const saved=await onFinished(blob,name,'Reel Edit')
        const url=URL.createObjectURL(blob);urls.current.add(url)
        URL.revokeObjectURL(rendered.url);urls.current.delete(rendered.url)
        setRendered({url,name,saved,blob,preset:rendered.preset});setCaptioned(true)
      }
    }catch(e){setError(ctrl.signal.aborted?'Captions cancelled. Your video is still here.':e instanceof Error?e.message:'Could not make captions.')}
    finally{job.current=null;onBusy(false);setStatus('');setExportProgress(null)}
  }

  const finishAndClear=async()=>{
    if(!rendered||switching.current||job.current||blocked||!draftReady)return
    const output=rendered
    const draft=snapshot()
    switching.current=true;onBusy(true);setStatus('Saving project to Library...');setError('')
    try{
      if(!output.saved){
        if(!await onFinished(output.blob,output.name,'Reel Edit'))throw new Error('MP4 save failed')
        setRendered({...output,saved:true})
      }
      await archiveReel(draft,output.name.replace(/\.mp4$/i,''),true)
      await saveActive(emptyDraft())
      replaceDraft(emptyDraft())
      setDraftState('ok')
      setNotice('Archived in Library. Ready for your next Reel.')
    }catch{setError('Could not finish archiving. Your project is still in the editor.')}
    finally{switching.current=false;setStatus('');onBusy(false)}
  }
  useEffect(()=>{
    if(!openProject||!visible||!draftReady||switching.current||blocked||reading||job.current)return
    if(draftState==='unavailable'){setError('Could not open the archive while your current draft storage is unavailable.');onProjectHandled();return}
    switching.current=true;onBusy(true);setError('');setStatus('Opening saved project...')
    const current=snapshot()
    void (async()=>{
      try{
        const next=await readReelArchive(openProject)
        const hadDraft=!!(current.main.length||current.overlay||current.music)
        if(hadDraft)await archiveReel(current,'Draft ? '+(current.main[0]?.name??current.overlay?.name??'Reel project'),false)
        await saveActive(next)
        replaceDraft(next)
        setNotice(hadDraft?'Project opened. Your previous draft is saved in Library.':'Saved project opened.')
      }catch{setError('Could not open the saved project. Your current draft is unchanged.')}
      finally{switching.current=false;setStatus('');onBusy(false);onProjectHandled()}
    })()
  // The archive command uses the current editor snapshot once per selection.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[openProject,visible,draftReady,blocked,reading])
  useEffect(()=>{
    if(!cleanedSource||!visible||!draftReady||switching.current||blocked||reading||job.current)return
    if(draftState==='unavailable'){setError('Reel draft storage is unavailable. Your current draft and cleaned copy are unchanged.');onCleanedHandled?.();return}
    switching.current=true;onBusy(true);setError('');setStatus('Opening cleaned video in Reel Edit…')
    const current=snapshot()
    void (async()=>{
      let temporaryUrl=''
      try{
        const {url,...clip}=await getAsset(new File([cleanedSource.blob],cleanedSource.name,{type:'video/mp4'}))
        temporaryUrl=url
        const aspect=clip.width/clip.height
        const format=(Object.keys(reelFormats) as ReelFormat[]).sort((a,b)=>Math.abs(Math.log(aspect/(reelFormats[a][0]/reelFormats[a][1])))-Math.abs(Math.log(aspect/(reelFormats[b][0]/reelFormats[b][1]))))[0]
        const next:ReelDraftData={...emptyDraft(),main:[clip],selected:clip.id,format,layout:{...initial,mainVolume:1}}
        const hadDraft=!!(current.main.length||current.overlay||current.music||current.extracted?.length||current.titles?.length||current.captions?.length)
        if(hadDraft)await archiveReel(current,'Draft – '+(current.main[0]?.name??current.overlay?.name??'Reel project'),false)
        await saveActive(next)
        replaceDraft(next)
        setDraftState('ok')
        setNotice((hadDraft?'Your previous draft is saved in Library. ':'')+'Use Text for an on-screen hook. Export the preview to add synced captions.')
      }catch{setError('Could not open the cleaned copy. Your current draft and cleaned copy are unchanged.')}
      finally{if(temporaryUrl)URL.revokeObjectURL(temporaryUrl);switching.current=false;setStatus('');onBusy(false);onCleanedHandled?.()}
    })()
  // Use the current editor snapshot only once for the explicit handoff.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[cleanedSource,visible,draftReady,blocked,reading])
  const disabled=!!status||reading||blocked||!draftReady
  const trayVisible=!playing&&!disabled&&(trayCaption?tool==='caption-placement':!!trayTitle&&tool==='text'&&colourTray?.index===activeTitle)
  const bufferedPreview=useRef<ReturnType<typeof createBufferedPreview>|null>(null)
  const bufferActive=useRef(false), bufferLoading=useRef(false), pendingPreview=useRef(0)
  const [previewOutput,setPreviewOutput]=useState<PreviewOutput>('direct')
  const [regularRecovery,setRegularRecovery]=useState(false)
  useEffect(()=>setRegularRecovery(false),[active?.id,overlay?.id])
  const hasAuxiliary=!!(overlay||music||extracted.length)
  const needsBufferPreview=appleTouch()&&(hasAuxiliary||main.length>1)
  const mixTracks=():PreviewTrack[]=>{
    const tracks:PreviewTrack[]=spans.flatMap(({clip,start,end},index)=>{
      const e=clip.edit??defaultClipEdit(clip.duration)
      if(e.freeze||e.reverse||detached(clip.id))return []
      return [{id:'main-'+clip.id,blob:clip.blob,start,end,from:e.from,rate:e.speed,gain:e.volume*(overlay?layout.mainVolume:1),sourceLength:clip.duration,fadeIn:Math.max(0,(spans[index-1]?.end??start)-start),fadeOut:Math.max(0,end-(spans[index+1]?.start??end))}]
    })
    if(overlay&&overlayTrack&&!detached(overlay.id))tracks.push({id:'overlay-'+overlay.id,blob:overlay.blob,start:overlayTrack.start,end:overlayTrack.start+overlayTrack.duration,from:layout.overlayFrom??0,rate:1,gain:Math.min(1.5,layout.overlayVolume??1),sourceLength:overlay.duration})
    if(music&&musicTrack)tracks.push({id:'music',blob:music.blob,start:musicTrack.start,end:musicTrack.start+musicTrack.duration,from:music.from,rate:1,gain:music.volume,sourceLength:music.duration})
    for(const a of extracted)tracks.push({id:'audio-'+a.id,blob:a.blob,start:a.start,end:Math.min(total,a.start+a.to-a.from),from:a.from,rate:1,gain:a.volume,sourceLength:a.duration})
    return tracks
  }
  const bufferMixer=()=>bufferedPreview.current??=createBufferedPreview(async track=>{
    try{return await extractReelAudio({blob:track.blob,duration:track.sourceLength,width:0,height:0},defaultClipEdit(track.sourceLength),()=>{})}
    catch(e){if(e instanceof Error&&/no audio/i.test(e.message))return null;throw e}
  },track=>extractLongPreviewAudio(track.blob))
  useEffect(()=>()=>{bufferedPreview.current?.dispose();bufferedPreview.current=null},[])
  const previewAudio=useRef<ReturnType<typeof createReelPreviewAudio>|null>(null)
  const previewMixer=()=>previewAudio.current??=createReelPreviewAudio(false)
  useEffect(()=>()=>{previewAudio.current?.dispose();previewAudio.current=null},[])
  const mainPreviewLevel=(clip?:Pick<Asset,'id'|'edit'>)=>{
    if(!clip||detached(clip.id))return 0
    return (clip.edit?.volume??1)*(overlay?layout.mainVolume:1)
  }
  useEffect(()=>{
    const media=sourceVideo.current
    if(media){if(bufferActive.current)media.muted=true;else previewMixer().setLevel(media,mainPreviewLevel(active))}
  // Slider changes update the main track during playback as well as on Play.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[active,overlay,layout.mainVolume,extracted])
  function stopPlayback(){clearBlend();boundaryHandoff.current=null;pendingPreview.current++;bufferActive.current=false;bufferLoading.current=false;bufferedPreview.current?.stopOutput();previewSlots.current.forEach(v=>v?.pause());overlayVideo.current?.pause();musicAudio.current?.pause();Object.values(audioEls.current).forEach(a=>a.pause());setPlaying(false)}
  const syncTracks=(t:number,run:boolean,exact=false)=>{
    if(bufferActive.current){
      if(run){if(exact)bufferMixer().pause();bufferMixer().sync(t,mixTracks())}
      else bufferMixer().pause()
    }
    const sync=(el:HTMLMediaElement|null,elapsed:number,len:number,offset:number,vol:number)=>{
      if(!el)return
      if(elapsed<0||elapsed>=len){el.pause();return}
      if(bufferActive.current){el.muted=true;if(el instanceof HTMLAudioElement){el.pause();return}}
      else previewMixer().setLevel(el,vol)
      if(Number.isFinite(el.duration)&&Math.abs(el.currentTime-(elapsed+offset))>(exact?.005:.18))el.currentTime=elapsed+offset
      if(run&&el.paused)void el.play().catch(()=>undefined)
      else if(!run)el.pause()
    }
    if(overlay&&overlayTrack)sync(overlayVideo.current,t-overlayTrack.start,overlayTrack.duration,layout.overlayFrom??0,(detached(overlay.id)?0:layout.overlayVolume??1))
    if(music&&musicTrack)sync(musicAudio.current,t-musicTrack.start,musicTrack.duration,music.from,music.volume)
    for(const a of extracted)sync(audioEls.current[a.id]??null,t-a.start,Math.min(a.to-a.from,total-a.start),a.from,a.volume)
  }
  const seek=(position:number,clipId?:string,resume=false,continuous=false)=>{
    clearMainFrame()
    clearBlend()
    setAt(position)
    const item=clipId?spans.find(x=>x.clip.id===clipId):[...spans].reverse().find(x=>x.start<=position)??spans[0]
    if(item){
      const e=item.clip.edit??defaultClipEdit(item.clip.duration)
      const mapped=Math.max(0,Math.min(e.to-e.from,(position-item.start)*e.speed))
      const time=e.reverse?Math.max(e.from,e.to-mapped-.03):Math.min(e.to-.02,e.from+mapped)
      if(item.clip.id!==active?.id){seekAfterMount.current=time;setSelected(item.clip.id);setPlayhead(time)}
      else if(sourceVideo.current&&Math.abs(sourceVideo.current.currentTime-time)>(resume?.005:.02)){sourceVideo.current.currentTime=time;setPlayhead(time)}
    }
    syncTracks(position,resume,!continuous)
  }
  const trimFromTimeline=(id:string,bounds:{from:number;to:number},edge:'left'|'right')=>{
    const clip=main.find(c=>c.id===id)
    if(!clip||disabled||clip.edit?.freeze)return
    const edit=clip.edit??defaultClipEdit(clip.duration)
    if(Math.abs(edit.from-bounds.from)<.0001&&Math.abs(edit.to-bounds.to)<.0001)return
    const next=main.map(c=>c.id===id?{...c,edit:{...edit,...bounds}}:c)
    const span=timelineSpans(next,planFor(next)).find(s=>s.clip.id===id)
    if(!span)return
    stopPlayback();invalidate();setMain(next)
    const time=edge==='left'?(edit.reverse?bounds.to-.02:bounds.from):(edit.reverse?bounds.from:bounds.to-.02)
    if(active?.id===id&&sourceVideo.current&&Number.isFinite(sourceVideo.current.duration))sourceVideo.current.currentTime=time
    else if(active?.id!==id){seekAfterMount.current=time;setSelected(id);setTrack('main')}
    setPlayhead(time);setAt(edge==='left'?span.start:Math.max(span.start,span.end-.02))
  }
  const deleteLabel=track==='overlay'?'Delete overlay':track==='music'?'Delete music':track==='audio'?'Delete audio':'Delete clip'
  const canDelete=track==='main'?!!active:track==='overlay'?!!overlay:track==='music'?!!music:track==='audio'?!!selectedAudio:false
  const deleteFromTimeline=()=>{
    if(disabled||!canDelete)return
    stopPlayback();setNotice('');setError('')
    if(track==='overlay'&&overlay){remove(overlay,true);setTrack('main');setTool('');return}
    if(track==='music'&&music){
      invalidate();if(musicUrl.current){URL.revokeObjectURL(musicUrl.current);urls.current.delete(musicUrl.current)}
      musicUrl.current=null;setTrackMusicUrl('');setMusic(null);setTrack('main');setTool('');return
    }
    if(track==='audio'){removeAudio();return}
    if(track==='main'&&active){
      const i=main.findIndex(c=>c.id===active.id)
      const next=main.filter(c=>c.id!==active.id)
      const follow=timelineSpans(next,planFor(next))[Math.min(i,next.length-1)]
      remove(active,false);setTool('')
      if(follow){const e=follow.clip.edit??defaultClipEdit(follow.clip.duration);seekAfterMount.current=e.reverse?Math.max(e.from,e.to-.02):e.from;setSelected(follow.clip.id);setPlayhead(seekAfterMount.current);setAt(follow.start)}
      else{setSelected('');setAt(0);setPlayhead(0)}
    }
  }
  const adjustCaptions=()=>{
    const first=captions.find(c=>c.text.trim())
    if(!first)return
    stopPlayback()
    setShowDraftCaptions(false);setShowOutput(false);setColourTray(null)
    setTrack('captions');setTool('caption-placement')
    seek(first.start+Math.min(.035,(first.end-first.start)/2))
  }
  const chooseTrack=(next:ReelTrack)=>{
    if(disabled)return
    stopPlayback();setTrack(next);setTool(next==='overlay'&&overlay?'position':next==='music'&&music||next==='audio'&&selectedAudio?'volume':'')
    if(next==='captions'){if(captions.some(c=>c.text.trim()))adjustCaptions();else if(titles.length)setTool('text');else openDraftCaptions()}
  }
  const addTrack=(next:ReelTrack)=>{
    if(disabled)return
    if(next==='main'&&main.length<10)mainInput.current?.click()
    if(next==='overlay')overlayInput.current?.click()
    if(next==='music')musicInput.current?.click()
    if(next==='captions')chooseTrack(next)
  }
  const [notice,setNotice]=useState('')
  const auxiliaryPosition=()=>{
    const position=(el:HTMLMediaElement|null,start:number,offset:number,length:number)=>{
      if(!el||el.paused||el.ended||el.seeking||el.readyState<2)return null
      const elapsed=el.currentTime-offset
      return elapsed>=0&&elapsed<length?start+elapsed:null
    }
    if(overlay&&overlayTrack){
      const pos=position(overlayVideo.current,overlayTrack.start,layout.overlayFrom??0,overlayTrack.duration)
      if(pos!==null)return pos
    }
    if(music&&musicTrack){
      const pos=position(musicAudio.current,musicTrack.start,music.from,musicTrack.duration)
      if(pos!==null)return pos
    }
    for(const a of extracted){
      const pos=position(audioEls.current[a.id]??null,a.start,a.from,Math.min(a.to-a.from,total-a.start))
      if(pos!==null)return pos
    }
    return null
  }
  // Prefer the presenter's media timestamp, not wall time. In mobile/WebView
  // playback, timeupdate may be sparse and currentTime can lag the painted frame.
  const mainFrame=useRef<{video:HTMLVideoElement;time:number;seen:number}|null>(null)
  const clearMainFrame=()=>{mainFrame.current=null}

  const tick=(video:HTMLVideoElement,secondaryTime?:number,atBoundary=false)=>{
    if(video!==sourceVideo.current||video.currentSrc!==active?.url||video.seeking||(boundaryHandoff.current&&boundaryHandoff.current!==active?.id))return
    const current=spans.find(s=>s.clip.id===active?.id)
    if(!current||!selectedEdit)return
    const frame=mainFrame.current
    const mainTime=frame?.video===video&&!video.ended&&!video.seeking&&performance.now()-frame.seen<300?frame.time:video.currentTime
    const sourceTime=secondaryTime===undefined?mainTime:Math.min(selectedEdit.to-.015,selectedEdit.from+(secondaryTime-current.start)*selectedEdit.speed)
    if(secondaryTime!==undefined&&!video.seeking&&Math.abs(video.currentTime-sourceTime)>.06)video.currentTime=sourceTime
    setPlayhead(sourceTime)
    if(secondaryTime===undefined?video.paused&&!(playing&&(video.ended||atBoundary)):!playing)return
    const t=secondaryTime??current.start+(sourceTime-selectedEdit.from)/selectedEdit.speed
    setAt(Math.min(current.end,Math.max(current.start,t)))
    syncTracks(t,true)
    const reachedEnd=video.currentTime>=selectedEdit.to-.018
    if(reachedEnd||t>=current.end-.018/selectedEdit.speed||video.ended||atBoundary){
      video.pause()
      const i=spans.indexOf(current),next=spans[i+1]
      if(next){
        boundaryHandoff.current=next.clip.id
        const warm=prepared.current
        const mixed=blending.current?.id===next.clip.id&&blending.current.into===warm?.video&&!warm.video.paused
        // Decode the next first frame before the cut. Reuse that element; changing
        // src at the seam costs a fresh load/seek and makes even hard cuts stall.
        if(warm&&warm.id===next.clip.id&&warm.video===previewSlots.current[1-liveSlot]&&
           warm.video.currentSrc===next.clip.url&&warm.video.readyState>=2&&!warm.video.seeking&&
           (mixed||overlapKind==='none'&&warm.video.paused&&Math.abs(warm.video.currentTime-warm.time)<.04)&&
           (!directVideoPicker||bufferActive.current||mainPreviewLevel(next.clip)===0)){
          const following=next.clip.edit??defaultClipEdit(next.clip.duration)
          clearMainFrame();seekAfterMount.current=null
          const presented=mixed?warm.video.currentTime:warm.time
          clearBlend(warm.video)
          sourceVideo.current=warm.video
          if(bufferActive.current)warm.video.muted=true
          else previewMixer().setLevel(warm.video,mainPreviewLevel(next.clip))
          setLiveSlot(1-liveSlot);setSelected(next.clip.id);setPlayhead(presented)
          setAt(next.start+(presented-following.from)/following.speed)
          if(warm.video.paused)void warm.video.play().catch(()=>undefined)
        }else{
          // Keep auxiliary tracks playing, and do not rewind at a crossfade overlap.
          seek(Math.max(next.start,Math.min(next.end-.02,t)),next.clip.id,true,true)
        }
      }
      else{setAt(total);stopPlayback()}
    }
  }
  const paintBlend=(video:HTMLVideoElement)=>{
    if(overlapKind==='none'||!playing||video.currentSrc!==active?.url||boundaryHandoff.current||!currentSpan||!standbySpan||!standby||!standbyEdit||
       !selectedEdit||selectedEdit.reverse||selectedEdit.freeze||video.paused||video.seeking)return
    const duration=currentSpan.end-standbySpan.start
    const t=currentSpan.start+(video.currentTime-selectedEdit.from)/selectedEdit.speed
    if(duration<=0||t<standbySpan.start-.005)return
    const into=previewSlots.current[1-liveSlot]
    if(!into||into.currentSrc!==standby.url||into.readyState<2||into.seeking||prepared.current?.id!==standby.id)return
    const progress=Math.max(0,Math.min(1,(t-standbySpan.start)/duration))
    if(blending.current?.into!==into){
      const target=standbyEdit.from+progress*duration*standbyEdit.speed
      if(Math.abs(into.currentTime-target)>.065){into.currentTime=target;return}
      blending.current={out:video,into,id:standby.id}
      if(bufferActive.current||directVideoPicker)into.muted=true
      into.style.zIndex='1'
      void into.play().catch(()=>{if(blending.current?.into===into)clearBlend()})
    }
    if(into.paused)return
    if(!bufferActive.current&&!directVideoPicker){
      previewMixer().setLevel(video,mainPreviewLevel(active)*(1-progress))
      previewMixer().setLevel(into,mainPreviewLevel(standby)*progress)
    }
    if(overlapKind==='wipeleft'){
      video.style.opacity='1'
      into.style.opacity='1'
      into.style.clipPath='inset(0 0 0 '+(1-progress)*100+'%)'
    }else if(overlapKind==='fade'||overlapKind==='slowfade'){
      video.style.opacity='1'
      into.style.opacity=String(progress)
    }else{
      if(frame.current)frame.current.style.backgroundColor=overlapKind==='fadewhite'?'white':'black'
      video.style.opacity=String(Math.max(0,1-progress*2))
      into.style.opacity=String(Math.max(0,progress*2-1))
    }
  }
  const boundaryDue=(v:HTMLVideoElement)=>!!(playing&&selectedEdit&&!selectedEdit.reverse&&!v.seeking&&(
    v.ended||v.readyState>=2&&v.currentTime>=selectedEdit.to-(v.paused?.045:.018)))
  const playbackLatest=useRef({tick,auxiliaryPosition,at,boundaryDue,paintBlend})
  playbackLatest.current={tick,auxiliaryPosition,at,boundaryDue,paintBlend}
  useEffect(()=>{
    if(!playing)return
    let frameId=0,last=0,stallSince=0
    let retried:HTMLVideoElement|null=null
    let videoFrameId=0,frameVideo:HTMLVideoElement|null=null
    const followFrames=(v:HTMLVideoElement|null)=>{
      if(frameVideo===v)return
      if(frameVideo&&videoFrameId)frameVideo.cancelVideoFrameCallback?.(videoFrameId)
      videoFrameId=0
      clearMainFrame()
      frameVideo=v
      if(!v?.requestVideoFrameCallback)return
      const sample=(now:number,frame:VideoFrameCallbackMetadata)=>{
        if(frameVideo!==v)return
        if(!v.paused&&!v.seeking&&Number.isFinite(frame.mediaTime))mainFrame.current={video:v,time:frame.mediaTime,seen:now}
        videoFrameId=v.requestVideoFrameCallback(sample)
      }
      videoFrameId=v.requestVideoFrameCallback(sample)
    }

    const loop=(now:number)=>{
      const v=sourceVideo.current
      followFrames(v)
      if(v)playbackLatest.current.paintBlend(v)
      if(v&&(now-last>=65||(!v.paused&&playbackLatest.current.boundaryDue(v)))){
        last=now
        const clock=playbackLatest.current
        if(!v.paused){
          stallSince=0;retried=null
          clock.tick(v)
        }else if(clock.boundaryDue(v)){
          stallSince=0;retried=null
          clock.tick(v,undefined,true)
        }else{
          const secondary=clock.auxiliaryPosition()
          if(secondary!==null){
            stallSince=0;retried=null
            if(secondary>clock.at+.005)clock.tick(v,secondary)
          }else{
            stallSince ||= now
            if(now-stallSince>=250&&retried!==v){
              retried=v
              void v.play().catch(()=>undefined)
            }
            if(now-stallSince>=1800){stopPlayback();setNotice('Playback was interrupted. Tap Play to resume.');return}
          }
        }
      }
      frameId=requestAnimationFrame(loop)
    }
    frameId=requestAnimationFrame(loop)
    return ()=>{cancelAnimationFrame(frameId);followFrames(null)}
  // The loop samples the latest render using playbackLatest.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[playing])

  useEffect(()=>{
    if(!needsBufferPreview)return
    const reset=()=>{
      if(!bufferedPreview.current)return
      stopPlayback()
      bufferLoading.current=false
      bufferedPreview.current.resetOutput()
      setNotice('')
    }
    const onVisibility=()=>{if(document.visibilityState==='hidden')reset()}
    document.addEventListener('visibilitychange',onVisibility)
    window.addEventListener('pagehide',reset)
    return ()=>{document.removeEventListener('visibilitychange',onVisibility);window.removeEventListener('pagehide',reset)}
  // A hidden Home Screen app can regain a running-but-silent AudioContext.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[needsBufferPreview])
  useEffect(()=>{
    if(!visible||!needsBufferPreview||!active||!overlay||!draftReady)return
    const timer=setTimeout(()=>{
      if(document.visibilityState==='hidden'||bufferLoading.current)return
      const tracks=mixTracks().filter(t=>t.id==='main-'+active.id||t.id==='overlay-'+overlay.id)
      bufferMixer().prime(tracks)
    },220)
    return ()=>clearTimeout(timer)
  // Prep only when the source clip pair changes, never for every slider edit.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[visible,needsBufferPreview,active?.blob,overlay?.blob,draftReady])
  const extendedTracks=(tracks:PreviewTrack[])=>main.length===1&&!!overlay&&!music&&!extracted.length&&
    !tracks.every(withinBufferedPreviewLimit)&&withinExtendedPreviewBudget(tracks)
  const mixCanStart=(tracks:PreviewTrack[])=>tracks.every(withinBufferedPreviewLimit)||extendedTracks(tracks)
  const togglePlay=(switchOutput=false,forceRegular=false)=>{
    if(!active||disabled)return
    if(playing&&!switchOutput&&!forceRegular){stopPlayback();return}
    if(selectedEdit?.reverse||selectedEdit?.freeze){setNotice('Reverse and freeze play in the exported preview.');return}
    if(bufferLoading.current&&!switchOutput&&!forceRegular)return
    setNotice('')
    const v=sourceVideo.current;if(!v){setNotice('Preview is still loading. Tap Play again in a moment.');return}
    const end=at>=total-.05
    if(standby)primeStandby(previewSlots.current[1-liveSlot],standby.url,standbyTime)
    const tracks=needsBufferPreview?mixTracks():[]
    const extended=extendedTracks(tracks)
    if(needsBufferPreview&&!forceRegular&&mixCanStart(tracks)){
      setRegularRecovery(false)
      const output=switchOutput?(previewOutput==='direct'?'speaker':'direct'):previewOutput
      if(switchOutput){stopPlayback();bufferedPreview.current?.resetOutput();setPreviewOutput(output)}
      const t=end?0:at
      if(end)seek(0)
      const generation=++pendingPreview.current
      bufferLoading.current=true
      setNotice(extended?'Preparing both sound tracks…':'Preparing sound for preview...')
      const ready=bufferMixer().prepare(tracks,output,extended)
      if(extended){
        // Keep both video layers moving while the two audio tracks are prepared.
        // Until the shared mix is ready, neither source should win iOS's output.
        bufferActive.current=true
        v.muted=true
        if(selectedEdit&&(v.currentTime<selectedEdit.from||v.currentTime>=selectedEdit.to-.05))v.currentTime=selectedEdit.from
        v.playbackRate=selectedEdit?.speed??1
        setPlaying(true);void v.play().catch(()=>undefined);syncTracks(t,true)
      }
      void ready.then(()=>{
        if(generation!==pendingPreview.current)return
        bufferActive.current=true
        const play=sourceVideo.current
        if(play){
          play.muted=true
          if(selectedEdit&&(play.currentTime<selectedEdit.from||play.currentTime>=selectedEdit.to-.05))play.currentTime=selectedEdit.from
          play.playbackRate=selectedEdit?.speed??1
        }
        setNotice('');setPlaying(true)
        // Anchor the shared mix to the current frame after longer audio preparation.
        if(extended&&play&&selectedEdit){
          const current=Math.max(0,(play.currentTime-selectedEdit.from)/selectedEdit.speed)
          syncTracks(current,true,true)
        }else{
          void play?.play().catch(()=>undefined)
          syncTracks(t,true)
        }
      }).catch(()=>{
        if(generation!==pendingPreview.current)return
        if(!hasAuxiliary){
          // Very large, silent or locally unsupported audio can still use the original player.
          bufferActive.current=false
          const v=sourceVideo.current
          if(v){
            previewMixer().unlock();previewMixer().setLevel(v,mainPreviewLevel(active))
            setPlaying(true);setNotice('');void v.play().catch(()=>undefined);return
          }
        }
        stopPlayback()
        setRegularRecovery(true)
        setNotice('The live sound mixer couldn’t start. Use regular preview to keep editing. Your export mix is unchanged.')
      }).finally(()=>{if(pendingPreview.current===generation)bufferLoading.current=false})
      return
    }
    if(needsBufferPreview){
      // Heavy sources must not wait for a full-file Web Audio decode.
      pendingPreview.current++;bufferActive.current=false;bufferLoading.current=false
      bufferedPreview.current?.stopOutput();setRegularRecovery(false)
    }
    if(end){seek(0);if(active.id!==main[0]?.id){setPlaying(true);return}}
    if(selectedEdit&&(v.currentTime<selectedEdit.from||v.currentTime>=selectedEdit.to-.05))v.currentTime=selectedEdit.from
    previewMixer().unlock()
    previewMixer().setLevel(v,mainPreviewLevel(active));v.playbackRate=selectedEdit?.speed??1
    const generation=++pendingPreview.current
    setPlaying(true)
    void v.play().catch(()=>{if(pendingPreview.current===generation&&v===sourceVideo.current){stopPlayback();setNotice('This clip couldn’t start in the live preview. Tap Play to retry.')}})
    syncTracks(end?0:at,true)
  }
  const toolHint=(name:string)=>{
    if(name==='Add clips')return 'A Reel can have up to 10 main clips.'
    if(name==='Transitions')return 'Add a second main clip to use transitions.'
    if(name==='Extract audio')return !active?'Add a clip first.':extracted.length>=5?'A Reel can have up to five extracted audio clips.':'This clip is already extracted or is a freeze frame.'
    if(name==='Duplicate audio')return 'A Reel can have up to five extracted audio clips.'
    if(name==='New Reel')return 'There is no draft to clear.'
    if(name==='Keyframes')return 'Add a main clip to set the overlay timing.'
    if(!active)return 'Add a main clip to use '+name+'.'
    if(name==='Split')return main.length>=10?'A Reel can have up to 10 main clips.':'Move the playhead inside the clip where you want to split it.'
    if(name==='Duplicate')return 'A Reel can have up to 10 main clips.'
    if(name==='Freeze')return main.length>8?'Leave room in your Reel for the new freeze clip.':'Use Freeze on a clip that is not reversed or already frozen.'
    if(name==='Stabilise'||name==='Reduce noise')return 'This tool is not needed on a freeze frame.'
    if(name==='Earlier')return 'This clip is already first.'
    if(name==='Later')return 'This clip is already last.'
    return 'Select a clip or another track to use '+name+'.'
  }
  const knobs=(name:string,icon:ReactNode,run:()=>void,off=false,pressed=false)=> <button key={name} type="button" aria-pressed={pressed?true:undefined} className={pressed?'reel-knob chosen':'reel-knob'} disabled={disabled} title={off?toolHint(name):undefined} onClick={()=>{if(off){setError('');setNotice(toolHint(name))}else{setNotice('');run()}}}>{icon}<span>{name}</span></button>
  // Capture native delivery once per input. WebKit may emit input and change
  // together; defer decoding so the default native picker event can finish.
  const receiveVideo=(input:HTMLInputElement,isOverlay:boolean)=>{
    if(delivering.current.has(input))return
    const selectedFiles=Array.from(input.files??[])
    const files=isOverlay?selectedFiles.slice(0,1):selectedFiles
    if(!files.length)return
    delivering.current.add(input)
    window.setTimeout(()=>{void add(files,isOverlay).finally(()=>{
      input.value=''
      delivering.current.delete(input)
    })},0)
  }
  const videoInput=(label:string,isOverlay:boolean,ref?:typeof mainInput,locked=false)=><input
    ref={ref} className="reel-native-video-input" type="file" aria-label={label} accept={isOverlay?"video/*":mainMediaAccept} multiple={!isOverlay} disabled={locked}
    onInput={e=>receiveVideo(e.currentTarget,isOverlay)} onChange={e=>receiveVideo(e.currentTarget,isOverlay)}/>
  const nativeVideo=(label:string,visible:string,icon:ReactNode,isOverlay:boolean,ref?:typeof mainInput,empty=false,locked=false)=>
    <span className={(empty?'reel-empty':'reel-knob')+' reel-native-video'} data-disabled={locked||undefined}>
      <span className="reel-native-video-label" aria-hidden="true">{icon}<span>{visible}</span></span>
      {videoInput(label,isOverlay,ref,locked)}
    </span>
  const toolsDock=useRef<HTMLElement>(null)
  const [dockEdges,setDockEdges]=useState({left:false,right:false})
  const editingOverlay=track==='overlay'&&!!overlay
  useEffect(()=>{if(toolsDock.current)toolsDock.current.scrollLeft=0},[track])
  useEffect(()=>{
    const dock=toolsDock.current
    if(!dock)return
    const updateEdges=()=>{
      const left=dock.scrollLeft>2,right=dock.scrollWidth-dock.clientWidth-dock.scrollLeft>2
      setDockEdges(before=>before.left===left&&before.right===right?before:{left,right})
    }
    const wheel=(e:WheelEvent)=>{
      if(e.ctrlKey||e.shiftKey||Math.abs(e.deltaX)>=Math.abs(e.deltaY)||e.deltaY===0)return
      const amount=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?dock.clientWidth:1)
      const scrolled=dock.scrollLeft
      const limit=dock.scrollWidth-dock.clientWidth
      const target=Math.max(0,Math.min(limit,scrolled+amount))
      if(Math.abs(target-scrolled)<1)return
      // A vertical mouse wheel moves the tools only when there is room in
      // that direction; trackpads and touch keep their native behaviour.
      if(e.cancelable)e.preventDefault()
      dock.scrollLeft=target
    }
    const ro=new ResizeObserver(updateEdges)
    ro.observe(dock)
    dock.addEventListener('scroll',updateEdges,{passive:true})
    dock.addEventListener('wheel',wheel,{passive:false})
    const first=requestAnimationFrame(updateEdges)
    return ()=>{cancelAnimationFrame(first);ro.disconnect();dock.removeEventListener('scroll',updateEdges);dock.removeEventListener('wheel',wheel)}
  },[track,overlay,music,selectedAudio])
  const pageTools=(direction:-1|1)=>{const dock=toolsDock.current;if(dock)dock.scrollBy({left:direction*Math.max(180,dock.clientWidth*.7),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})}
  const nativeTimelinePicker=directVideoPicker?<span className="reel-timeline-add reel-native-video" data-disabled={disabled||main.length>=10||undefined}>
    <Plus size={15} aria-hidden="true"/>{videoInput('Add photos or videos from timeline',false,undefined,disabled||main.length>=10)}
  </span>:undefined
  const addMainTool=directVideoPicker?nativeVideo('Add main clips','Add clips',<Plus size={22}/>,false,mainInput,false,disabled||main.length>=10):knobs('Add clips',<Plus size={22}/>,()=>addTrack('main'),main.length>=10)
  const mode=(key:string,forTrack:ReelTrack=track)=>()=>{if(key!=='volume'||forTrack!==track)stopPlayback();setTrack(forTrack);setTool(t=>t===key?'':key)}
  const trimNumber=(label:string,value:number,min:number,max:number,change:(n:number)=>void)=> <label>{label}<input type="number" min={min} max={max} step=".1" value={Number(value.toFixed(2))} disabled={disabled} onChange={e=>{const n=e.currentTarget.valueAsNumber;if(Number.isFinite(n))change(Math.max(min,Math.min(max,n)))}}/></label>
  const repair=selectedEdit?.repair
  const updateRepair=(part:Partial<ReelRepair>)=>editClip({repair:{...(repair??initialRepair),...part}})
  const range=(label:string,val:number,min:number,max:number,step:number,fn:(v:number)=>void)=> <label>{label}<input type="range" min={min} max={max} step={step} value={val} disabled={disabled} onChange={e=>fn(Number(e.target.value))}/></label>
  const projectTools=<>
      {directVideoPicker?nativeVideo('Add overlay',overlay?'Replace overlay':'Overlay',<Layers2 size={21}/>,true,overlayInput,false,disabled):knobs(overlay?'Replace overlay':'Overlay',<Layers2 size={21}/>,()=>addTrack('overlay'))}
      {knobs(music?'Replace music':'Music',<Music2 size={21}/>,()=>addTrack('music'))}
      {knobs('Text',<Captions size={21}/>,()=>{if(titles.length){stopPlayback();setTrack('captions');setTool('text')}else newTitle()},!main.length,tool==='text')}
      {knobs('Captions',<Captions size={21}/>,openDraftCaptions,!main.length,showDraftCaptions)}
      {knobs('New Reel',<Plus size={21}/>,()=>{if(!window.confirm('Start a new Reel? This clears the current Reel draft on this device. Your finished videos and original files stay untouched.'))return;stopPlayback();invalidate();for(const url of urls.current)URL.revokeObjectURL(url);urls.current.clear();musicUrl.current=null;cached.current=null;setMain([]);setOverlay(null);setMusic(null);setExtracted([]);setAudioSelection('');setAudioUrls({});setTitles([]);setActiveTitle(0);setTrackMusicUrl('');setSelected('');setFormat('9:16');setFade(true);setJoins({});setSelectedJoin(null);setLayout(initial);setCutout(false);setTrack('main');setTool('');setAt(0);setError('')},!main.length&&!overlay&&!music&&!extracted.length)}
  </>
  const overlayVisible=!!overlayTrack&&((!playing&&track==='overlay')||(at>=overlayTrack.start&&at<overlayTrack.start+overlayTrack.duration))
  const liveMask=polishedMask
  const cleaning=track==='overlay'&&tool==='mask'&&cleanupMode&&!!liveMask&&!partialMask
  const cleanupPoint=(e:PointerEvent<HTMLDivElement>)=>{
    const r=e.currentTarget.getBoundingClientRect()
    return {x:Math.max(0,Math.min(1,(e.clientX-r.left)/Math.max(1,r.width))),y:Math.max(0,Math.min(1,(e.clientY-r.top)/Math.max(1,r.height)))}
  }
  const rect=(a:{x:number;y:number},b:{x:number;y:number})=>({left:Math.min(a.x,b.x),top:Math.min(a.y,b.y),width:Math.abs(a.x-b.x),height:Math.abs(a.y-b.y)})
  const overlayDown=(e:PointerEvent<HTMLDivElement>)=>{
    if(!cleaning){startDrag(e);return}
    if(disabled||e.button!==0||(layout.cleanup?.length??0)>=6)return
    e.preventDefault();stopPlayback();e.currentTarget.setPointerCapture(e.pointerId)
    const p=cleanupPoint(e);stroke.current={...p,id:e.pointerId};setCleanupBox(rect(p,p))
  }
  const overlayMove=(e:PointerEvent<HTMLDivElement>)=>{
    if(!cleaning){moveDrag(e);return}
    if(stroke.current?.id===e.pointerId)setCleanupBox(rect(stroke.current,cleanupPoint(e)))
  }
  const overlayUp=(e:PointerEvent<HTMLDivElement>)=>{
    drag.current=null
    if(stroke.current?.id!==e.pointerId)return
    const box=rect(stroke.current,cleanupPoint(e));stroke.current=null;setCleanupBox(null)
    if(box.width>=.02&&box.height>=.02){
      update({cleanup:[...(layout.cleanup??[]),box]});setCleanupMode(false)
    }
  }
  const clearStroke=()=>{drag.current=null;stroke.current=null;setCleanupBox(null)}

  const cutoutStyle:CSSProperties={opacity:overlayOpacity,clipPath:layout.shape==='rectangle'?'inset(12%)':layout.shape==='oval'?'ellipse(48% 48% at 50% 50%)':undefined}
  return <section className="reel-editor" aria-label="Reel Edit">
    <header className="reel-top">
      <button type="button" className="reel-icon" aria-label="Back to Studio" disabled={disabled} onClick={()=>{stopPlayback();onBack()}}><ArrowLeft size={22}/></button>
      <div className="reel-project-name"><h1>Reel Edit</h1>{main.length>0&&<small data-testid="reel-draft-state">{draftState==='ok'?'Draft saved':draftState==='saving'?'Saving draft…':'Draft not saved'}</small>}</div>
      <div className="reel-export-controls">
        <button type="button" className="reel-icon reel-export-settings" aria-label="Export settings" aria-expanded={showQuality} disabled={disabled||!main.length} onClick={()=>setShowQuality(x=>!x)}><SlidersHorizontal size={17}/></button>
        <button type="button" className="reel-export" disabled={disabled||!main.length} onClick={()=>{setShowQuality(false);if(rendered)setShowOutput(true);else void render()}}>Export</button>
        {showQuality&&<section className="reel-export-options" aria-label="Export quality">
          <label>Quality<select aria-label="Quality" value={quality} onChange={e=>{const next=e.target.value as ReelExportPreset; if(next!==quality){invalidate(true);setQuality(next);setError('')}}}>
            {(Object.keys(reelExportPresets) as ReelExportPreset[]).map(id=><option key={id} value={id} disabled={!!reelExportGuard(id,main,overlay,mobileExport)}>{reelExportPresets[id].label}</option>)}
          </select></label>
          <p>{reelExportGuard('4k-30',main,overlay,mobileExport)||(mobileExport?'4K on phones: one clip, up to 6 seconds and 40 MB. It can be slow; keep PitchCut open. 1080p is more reliable.':'4K supports short single-clip edits. Higher resolution will not add detail to your original.')}</p>
          <p>60 fps preserves extra motion only if the source has it.</p>
          <button type="button" onClick={()=>setShowQuality(false)}>Done</button>
        </section>}
      </div>
    </header>
    <div className="reel-viewer">
      <div className="reel-preview-stage">
      <div className="reel-frame" ref={frame} style={{aspectRatio:w+'/'+h,'--reel-aspect':w/h,touchAction:tool==='text'||tool==='caption-placement'?'none':undefined} as CSSProperties}
        onPointerDown={e=>{if(titleGesture.current)titleDown(e,titleGesture.current.index)}} onPointerMove={titleMove} onPointerUp={titleEnd} onPointerCancel={titleEnd} onLostPointerCapture={titleEnd}>
        {active?[0,1].map(slot=>{
          const front=slot===liveSlot,clip=front?active:standby,edit=front?selectedEdit:standbyEdit
          return <video key={slot} ref={el=>{previewSlots.current[slot]=el}} className={front?'reel-main-video':'reel-standby-video'}
            src={clip?.url} playsInline preload="auto" aria-hidden={!front||undefined}
            style={{position:'absolute',inset:0,width:'100%',height:'100%',opacity:front?1:0,pointerEvents:'none',
              objectFit:edit?.fill?'cover':'contain',transform:'rotate('+(edit?.angle??0)+'deg) scale('+(edit?.zoom??1)+') scaleX('+(edit?.mirror?-1:1)+')',
              filter:'brightness('+(1+(edit?.brightness??0))+') contrast('+(edit?.contrast??1)+') saturate('+(edit?.saturation??1)+')'}}
            onLoadedMetadata={e=>{
              const v=e.currentTarget
              if(!clip||v.currentSrc!==clip.url)return
              v.playbackRate=edit?.speed??1
              if(!front){
                v.muted=true
                if(Math.abs(v.currentTime-standbyTime)>.002)v.currentTime=standbyTime
                prepared.current={video:v,id:clip.id,time:standbyTime}
                if(playing)primeStandby(v,clip.url,standbyTime)
                return
              }
              const target=seekAfterMount.current??edit?.from??0;seekAfterMount.current=null
              if(Math.abs(v.currentTime-target)>.002)v.currentTime=target
              if(boundaryHandoff.current===clip.id)boundaryHandoff.current=null
              if(bufferActive.current)v.muted=true;else previewMixer().setLevel(v,mainPreviewLevel(clip))
              if(playing&&!edit?.reverse)void v.play().catch(()=>undefined)
            }}
            onCanPlay={e=>{const v=e.currentTarget;if(front&&playing&&v===sourceVideo.current&&v.paused&&!edit?.reverse)void v.play().catch(()=>undefined)}}
            onPlay={e=>{if(front&&e.currentTarget===sourceVideo.current&&!e.currentTarget.paused)setPlaying(true)}}
            onSeeking={front?clearMainFrame:undefined} onTimeUpdate={front?e=>tick(e.currentTarget):undefined} onEnded={front?e=>tick(e.currentTarget):undefined}/>
        }):directVideoPicker?nativeVideo('Add your clips','Add your clips',<Plus size={28}/>,false,undefined,true,disabled):<button type="button" className="reel-empty" disabled={disabled} onClick={()=>addTrack('main')}><Plus size={28}/><span>Add your clips</span></button>}
        {overlay&&box&&<div hidden={!overlayVisible} aria-label={cleaning?'Draw cleanup area on overlay':'Drag to position overlay'} className={track==='overlay'?'reel-layer selected':'reel-layer'} style={{width:box.w/w*100+'%',height:box.h/h*100+'%',left:box.x/w*100+'%',top:box.y/h*100+'%'}} onPointerDown={overlayDown} onPointerMove={overlayMove} onPointerUp={overlayUp} onPointerCancel={clearStroke} onLostPointerCapture={clearStroke}>
          <video ref={overlayVideo} src={overlay.url} muted={false} playsInline preload="auto" style={cutoutStyle}/>
          {liveMask&&<OverlayCutoutPreview key={overlay.id} mask={liveMask} partial={partialMask} videoRef={overlayVideo} visible={visible&&overlayVisible} playing={playing} style={cutoutStyle}/>}
          {cleanupBox&&cleaning&&<span aria-hidden="true" style={{position:'absolute',zIndex:2,pointerEvents:'none',left:cleanupBox.left*100+'%',top:cleanupBox.top*100+'%',width:cleanupBox.width*100+'%',height:cleanupBox.height*100+'%',outline:'2px solid #7ff3c0',background:'#7ff3c033'}}/>}
          {track==='overlay'&&!cleaning&&<button type="button" className="reel-overlay-resize" aria-label="Resize overlay" disabled={disabled} onPointerDown={startResize} onPointerMove={moveResize} onLostPointerCapture={()=>{resize.current=null}} onKeyDown={e=>{if(['ArrowLeft','ArrowDown','ArrowRight','ArrowUp'].includes(e.key)){e.preventDefault();update({size:Math.max(.15,Math.min(1,layout.size+(['ArrowRight','ArrowUp'].includes(e.key)?.025:-.025)))})}}}><Crop size={14}/></button>}
        </div>}
        {tool==='repair'&&repair&&<span aria-hidden="true" style={{position:'absolute',zIndex:6,pointerEvents:'none',left:Math.max(.006,Math.min(1-repair.width-.006,repair.x-repair.width/2))*100+'%',top:Math.max(.006,Math.min(1-repair.height-.006,repair.y-repair.height/2))*100+'%',width:repair.width*100+'%',height:repair.height*100+'%',border:'2px solid #54f6bb',boxSizing:'border-box'}}/>}
        {titles.map((t,index)=>{
          if(!t.text.trim()||at<t.start||at>t.end)return null
          const s=reelTextStyle(t), selected=tool==='text'&&index===activeTitle, editable=!playing&&!disabled
          const style:CSSProperties={left:s.x*100+'%',top:s.y*100+'%',right:'auto',color:s.color,fontSize:titleFrameHeight?Math.max(1,s.size*titleFrameHeight):undefined,...{'--reel-letter-edge':s.edgeColor}}
          return <div key={index} className={'reel-title-overlay reel-title-direct treatment-'+s.look+(editable?' editable':'')+(selected&&editable?' selected':'')} style={style}
            onPointerDown={e=>titleDown(e,index)} onPointerMove={titleMove} onPointerUp={titleEnd} onPointerCancel={titleEnd} onLostPointerCapture={titleEnd}>
            <button type="button" className="reel-title-face" disabled={!editable} aria-label={'Move text: '+t.text}
              onClick={e=>{if(e.detail===0){setActiveTitle(index);setTrack('captions');setTool('text');setColourTray({index})}}}
              onKeyDown={e=>{const delta={ArrowLeft:[-.015,0],ArrowRight:[.015,0],ArrowUp:[0,-.015],ArrowDown:[0,.015]}[e.key];if(!delta)return;e.preventDefault();invalidate(true);patchTitle(index,{x:Math.max(.02,Math.min(.98,s.x+delta[0])),y:Math.max(.01,Math.min(.95,s.y+delta[1]))})}}>{t.text}</button>
          </div>
        })}
        {captions.filter(c=>c.text.trim()&&at>=c.start&&at<c.end).slice(0,1).map(c=>{
          const words=spokenCaptionWords(c)
          const editable=!disabled&&!playing&&!cleaning&&tool!=='repair'
          return <div className={'reel-live-caption reel-caption-direct treatment-'+captionStyle.look+(editable?' editable':'')+(editable&&tool==='caption-placement'?' selected':'')} key={c.id}
            aria-label={editable?'Move captions: '+c.text:c.text} tabIndex={editable?0:undefined}
            style={{left:captionStyle.x*100+'%',bottom:(1-captionStyle.y)*100+'%',maxWidth:Math.min(.90,2*(Math.min(captionStyle.x,1-captionStyle.x)-.02))*100+'%',fontSize:titleFrameHeight?titleFrameHeight*captionStyle.size:undefined,color:captionStyle.color,'--caption-highlight':captionStyle.highlight,'--reel-letter-edge':captionStyle.edgeColor} as CSSProperties}
            onPointerDown={e=>{if(editable)titleDown(e,-1)}} onFocus={()=>{if(editable){setTrack('captions');setTool('caption-placement')}}}
            onKeyDown={e=>{if(editable&&(e.key==='Enter'||e.key===' ')){e.preventDefault();setColourTray({index:-1});return}const delta={ArrowLeft:[-.015,0],ArrowRight:[.015,0],ArrowUp:[0,-.015],ArrowDown:[0,.015]}[e.key];if(!editable||!delta)return;e.preventDefault();const next=reelCaptionLook({...captionStyle,x:captionStyle.x+delta[0],y:captionStyle.y+delta[1]});editCaptionLook({x:next.x,y:next.y})}}>
            {words?words.map(({word,start},i)=><span key={i} className={at>=start?'said':undefined}>{word}{i<words.length-1?' ':''}</span>):c.text}
          </div>
        })}
        {centreGuides&&<div className="reel-centre-guides" aria-hidden="true">
          <i className="reel-centre-axis vertical" data-aligned={centreGuides.x}/>
          <i className="reel-centre-axis horizontal" data-aligned={centreGuides.y}/>
        </div>}
        {trackMusicUrl&&music&&<audio ref={musicAudio} src={trackMusicUrl} preload="metadata"/>}
        {extracted.map(a=><audio key={a.id} ref={el=>{if(el)audioEls.current[a.id]=el;else delete audioEls.current[a.id]}} src={audioUrls[a.sourceId]} preload="metadata"/>)}
      </div>
      {tool==='text'&&titles[activeTitle]&&!playing&&<label className="reel-title-side-size" aria-label="Text size"><span aria-hidden="true">A+</span><input aria-label="Text size slider" type="range" min={reelTextSizeMin} max={reelTextSizeMax} step={.002} value={reelTextStyle(titles[activeTitle]).size} disabled={disabled} onChange={e=>editTitle({size:Number(e.target.value)})}/><span aria-hidden="true">A-</span></label>}
      {tool==='caption-placement'&&captions.some(c=>c.text.trim())&&!playing&&<label className="reel-title-side-size" aria-label="Caption size"><span aria-hidden="true">A+</span><input aria-label="Caption size slider" type="range" min={reelTextSizeMin} max={reelTextSizeMax} step={.002} value={captionStyle.size} disabled={disabled} onChange={e=>editCaptionLook({size:Number(e.target.value)})}/><span aria-hidden="true">A-</span></label>}
      </div>
      <div className="reel-viewer-dock">
      
      {trayVisible&&colourTray&&<section className="reel-colour-tray" aria-label={trayCaption?'Caption colours':'Text colours'}>
        <div className="reel-colour-tray-head">
          <strong>{trayCaption?'Caption colour':'Text colour'}</strong>
          <select aria-label={trayCaption?'Caption style':'Text style'} value={trayLook.look} onChange={e=>{const look=e.target.value as ReelTreatment;if(trayCaption)editCaptionLook({look});else editTitle({look})}}>{reelTreatments.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>
          {trayLook.look!=='plain'&&<label className="reel-colour-edge">{trayLook.look==='box'?'Box':'Outline'}<input type="color" aria-label={trayLook.look==='box'?'Box colour':'Outline colour'} value={trayLook.edgeColor} onChange={e=>{const paint=trayLook.look==='box'?{boxColor:e.target.value}:{outlineColor:e.target.value};if(trayCaption)editCaptionLook(paint);else editTitle(paint)}}/></label>}
          <button type="button" className="reel-colour-done"  aria-label="Close colour tray" onClick={()=>setColourTray(null)}><Check size={17}/></button>
        </div>
        <div className="reel-colour-swatches">{colourSwatches.map(([name,color])=><button key={color} type="button" aria-label={name} aria-pressed={!captionColourMixed&&trayColour===color} onClick={()=>setTrayColour(color)} style={{'--swatch':color} as CSSProperties}/>)}<label className="reel-colour-custom">Custom<input type="color" aria-label={trayCaption?'Custom caption colour':'Text colour'} value={trayColour} onChange={e=>setTrayColour(e.target.value)}/></label></div>
      </section>}
      <div className="reel-transport">
        <button type="button" className="reel-icon" aria-label="Jump to start" disabled={disabled||!main.length} onClick={()=>{stopPlayback();seek(0)}}><SkipBack size={18}/></button>
        <button type="button" className="reel-icon reel-play" aria-label={playing?'Pause':'Play'} disabled={disabled||!main.length} onClick={()=>togglePlay()}>{playing?<Pause size={23}/>:<Play size={23}/>}</button>
        <button type="button" className="reel-icon reel-ratio" aria-label="Aspect ratio" disabled={disabled} onClick={mode('canvas','main')}>{format}</button>
      </div>
      </div>
      {needsBufferPreview&&(regularRecovery||overlay&&mixCanStart(mixTracks()))&&<div className="reel-audio-recovery"><button type="button" disabled={disabled} onClick={()=>regularRecovery?togglePlay(false,true):togglePlay(true)}>{regularRecovery?'Use regular preview':previewOutput==='direct'?'No sound? Switch preview audio':'Use regular preview audio'}</button></div>}
      {reading?<p className="reel-inline" role="status">Reading your media…</p>:status?<div className="reel-inline" role="status"><span>{status==='Preparing overlay cutout.'?(maskStage==='loading'?'Cutout: loading the engine...':maskStage==='processing'&&maskProgress!==null?'Cutout: '+maskProgress+'%':'Cutout: reading the overlay...'):status}</span>{(/cutout|Removing|^Captions:|Preparing caption audio/.test(status))&&<button type="button" onClick={()=>job.current?.abort()}>Cancel</button>}</div>:error?<div className="reel-inline reel-error" role="alert">{error}<button type="button" aria-label="Dismiss error" onClick={()=>setError('')}><X size={16}/></button></div>:notice?<div className="reel-inline" role="status">{notice}</div>:overlay&&cutout&&maskError?<div className="reel-inline reel-error" role="status"><span>{maskError} The overlay is unchanged in the preview.</span><button type="button" onClick={()=>setMaskAttempt(v=>v+1)}>Retry cutout</button></div>:overlay&&cutout&&maskProgress!==null?<div className="reel-inline" role="status"><span>{maskStage==='reading'?'Cutout: reading the overlay...':maskStage==='loading'?'Cutout: loading the engine...':'Cutout: '+maskProgress+'%'}</span><button type="button" onClick={()=>{invalidate();setCutout(false)}}>Cancel cutout</button></div>:overlay&&liveMask&&track==='overlay'?<p className="reel-preview-note">{cleaning?'Draw around the leftover background.':overlayOpacity<1?'Background removed. Person opacity is '+Math.round(overlayOpacity*100)+'%.':'Background removed. Drag to move; use the corner to resize.'}</p>:null}
    </div>
    <ReelTimeline activeJoin={selectedJoin} spans={spans} total={total} at={at} playing={playing} track={track} overlay={overlayTrack} music={musicTrack} extracted={extracted.map(a=>({...a,duration:Math.min(a.to-a.from,Math.max(0,total-a.start))}))} activeAudio={selectedAudio?.id??''} onSelectAudio={(id,t)=>{stopPlayback();setAudioSelection(id);setTrack('audio');setTool('trim');seek(t)}} captions={captions.length+titles.length} active={active?.id} disabled={disabled} nativeMainPicker={nativeTimelinePicker} onSeek={(t,manual)=>{const keepPlaying=!!manual&&playing&&t<total-.05;if(manual&&!keepPlaying)stopPlayback();seek(t,undefined,keepPlaying)}} 
          onJoin={(i,start)=>{stopPlayback();setTrack('main');setTool('');setSelectedJoin(i);seek(start,main[i]?.id)}}
          onSelect={(id,start)=>{setSelectedJoin(null);chooseTrack('main');seek(start,id)}} deleteLabel={deleteLabel} canDelete={canDelete} onDelete={deleteFromTimeline} onTrim={trimFromTimeline} onPause={stopPlayback} onTrack={chooseTrack} onAdd={addTrack}/>
    {selectedJoin!==null&&main[selectedJoin-1]&&main[selectedJoin]&&<ReelTransitionPicker join={selectedJoin}
      selected={normalizeTransition(fadePlan[selectedJoin-1])} onClose={()=>{
        const out=spans[selectedJoin-1],into=spans[selectedJoin]
        setSelectedJoin(null)
        // Play should start before the seam, so a newly chosen effect is
        // visible immediately rather than starting on the incoming clip.
        if(out&&into)seek(Math.max(out.start,into.start-.32),out.clip.id)
      }}
      onSelect={(value:ReelTransition)=>{invalidate();const k=joinKey(main[selectedJoin-1],main[selectedJoin]);setJoins(old=>({...old,[k]:value}))}}
      onApplyAll={()=>{invalidate();const value=normalizeTransition(fadePlan[selectedJoin-1]);setFade(value!=='none');
        setJoins(value==='none'||value==='fade'?{}:Object.fromEntries(main.slice(1).map((clip,i)=>[joinKey(main[i],clip),value])))}}/>}
    {tool&&tool!=='captions'&&tool!=='caption-placement'&&<section className={editingOverlay?"reel-tool-sheet reel-overlay-sheet":"reel-tool-sheet"} aria-label="Selected tool">
      <header><strong>{tool==='canvas'?'Aspect ratio':tool==='crop'?'Crop & fit':tool==='trim'?'Trim':tool==='position'?'Overlay position':tool==='volume'?'Volume':tool==='speed'?'Speed':tool==='opacity'?'Opacity':tool==='mask'?'Mask':tool==='text'?'Text':tool==='adjust'?'Adjust':tool==='repair'?'Remove spot':tool==='motion'?'Overlay keyframes':'Transitions'}</strong><button type="button" className="reel-icon" aria-label="Done editing tool" onClick={()=>setTool('')}><Check size={19}/></button></header>
      {tool==='canvas'&&<label>Canvas <select value={format} disabled={disabled} onChange={e=>{invalidate();setFormat(e.target.value as ReelFormat)}}><option>9:16</option><option>4:5</option><option>1:1</option><option>16:9</option></select></label>}
      {tool==='crop'&&selectedEdit&&<>
        <label>Framing <select value={selectedEdit.fill?'fill':'fit'} disabled={disabled} onChange={e=>editClip({fill:e.target.value==='fill'})}><option value="fit">Fit entire clip</option><option value="fill">Fill canvas</option></select></label>
        {range('Zoom '+Math.round((selectedEdit.zoom??1)*100)+'%',selectedEdit.zoom??1,1,2.5,.01,zoom=>editClip({zoom}))}
        <button type="button" className="button secondary" disabled={disabled} onClick={()=>editClip({fill:false,zoom:1})}>Reset framing</button>
      </>}
      {tool==='fade'&&<label><input type="checkbox" checked={fade} disabled={disabled} onChange={e=>{invalidate();setFade(e.target.checked);setJoins({})}}/> Short fades between clips</label>}
      {tool==='trim'&&track==='main'&&active&&selectedEdit&&<>
        <p className="reel-preview-note">Drag the white ends of the selected clip, or enter exact times below.</p>
        {trimNumber('Trim start',selectedEdit.from,0,selectedEdit.to-.1,from=>editClip({from}))}
        {trimNumber('Trim end',selectedEdit.to,selectedEdit.from+.1,active.duration,to=>editClip({to}))}
      </>}
      {tool==='trim'&&track==='overlay'&&overlay&&<>
        {trimNumber('Overlay trim start',layout.overlayFrom??0,0,(layout.overlayTo??overlay.duration)-.1,overlayFrom=>update({overlayFrom}))}
        {trimNumber('Overlay trim end',layout.overlayTo??overlay.duration,(layout.overlayFrom??0)+.1,overlay.duration,overlayTo=>update({overlayTo}))}
        {range('Start overlay at '+layout.start.toFixed(1)+'s',layout.start,0,Math.max(0,total-.1),.1,start=>update({start}))}
      </>}
      {tool==='trim'&&track==='audio'&&selectedAudio&&<>
        {trimNumber('Audio trim start',selectedAudio.from,0,selectedAudio.to-.05,from=>editAudio({from}))}
        {trimNumber('Audio trim end',selectedAudio.to,selectedAudio.from+.05,selectedAudio.duration,to=>editAudio({to}))}
        {range('Start extracted audio at '+selectedAudio.start.toFixed(1)+'s',selectedAudio.start,0,Math.max(0,total-.05),.05,start=>editAudio({start}))}
      </>}
      {tool==='volume'&&track==='audio'&&selectedAudio&&range('Extracted audio volume',selectedAudio.volume,0,1,.01,volume=>editAudio({volume}))}
      {tool==='trim'&&track==='music'&&music&&<>
        {trimNumber('Music trim start',music.from,0,music.to-.1,from=>updateMusic({from}))}
        {trimNumber('Music trim end',music.to,music.from+.1,music.duration,to=>updateMusic({to}))}
        {range('Start music at '+music.start.toFixed(1)+'s',music.start,0,Math.max(0,total-.1),.1,start=>updateMusic({start}))}
      </>}
      {tool==='position'&&overlay&&<>
        {range('Size',layout.size,.15,1,.01,size=>update({size}))}
        {range('Left / right',layout.x,0,1,.01,x=>update({x}))}
        {range('Up / down',layout.y,0,1,.01,y=>update({y}))}
      </>}
      {tool==='motion'&&overlay&&<>
        <p>Move the playhead along the overlay track, add a keyframe, then set its position. The overlay moves between those points.</p>
        <button type="button" className="button secondary" disabled={disabled||!motionAvailable||!!point||(layout.motion?.length??0)>=12} onClick={()=>markPosition()}>Add keyframe at {at.toFixed(2)}s</button>
        {point&&<>{range('Keyframe left / right',point.x,0,1,.01,x=>markPosition({x}))}{range('Keyframe up / down',point.y,0,1,.01,y=>markPosition({y}))}<button type="button" className="button secondary" disabled={disabled} onClick={()=>update({motion:layout.motion?.filter(p=>p.t!==motionTime)})}>Delete this keyframe</button></>}
        {!!layout.motion?.length&&<button type="button" className="button secondary" disabled={disabled} onClick={()=>update({motion:undefined})}>Clear keyframes ({layout.motion.length})</button>}
      </>}
      {tool==='opacity'&&overlay&&<>
        {range((cutout?'Person opacity ':'Overlay opacity ')+Math.round(overlayOpacity*100)+'%',overlayOpacity,0,1,.01,value=>update(cutout?{cutoutOpacity:value}:{opacity:value}))}
        {overlayOpacity<1&&<button type="button" className="button secondary" onClick={()=>update(cutout?{cutoutOpacity:1}:{opacity:1})}>Restore full opacity</button>}
      </>}
      {tool==='mask'&&overlay&&<><label>Overlay shape <select value={layout.shape??'none'} disabled={disabled} onChange={e=>update({shape:e.target.value as ReelLayout['shape']})}><option value="none">None</option><option value="rectangle">Rectangle</option><option value="oval">Oval</option></select></label>
        {liveMask&&!partialMask&&<>
          <div className="heading-actions">
            <button type="button" className="button secondary" aria-pressed={cleaning} disabled={disabled||(layout.cleanup?.length??0)>=6} onClick={()=>{stopPlayback();setCleanupMode(!cleaning);clearStroke()}}>{cleaning?'Cancel cleanup':'Clean up edges'}</button>
            {!!layout.cleanup?.length&&<button type="button" className="button secondary" disabled={disabled} onClick={()=>{
                update({cleanup:layout.cleanup?.slice(0,-1)})
              }}>Undo cleanup</button>}
          </div>
          {cleaning&&<p className="reel-preview-note">Drag a box around the bit to erase. It is removed for the whole overlay.</p>}
        </>}
      </>}
      {tool==='repair'&&selectedEdit&&<>
        <p>Blend a small, stationary spot into its surroundings. This works best on plain backgrounds. Check the exported preview.</p>
        {repair?<>{range('Spot left / right',repair.x,.02,.98,.01,x=>updateRepair({x}))}
        {range('Spot up / down',repair.y,.02,.98,.01,y=>updateRepair({y}))}
        {range('Spot width',repair.width,.03,.3,.01,width=>updateRepair({width}))}
        {range('Spot height',repair.height,.03,.3,.01,height=>updateRepair({height}))}
        <button type="button" className="button secondary" onClick={()=>editClip({repair:undefined})}>Remove repair</button></>:
        <button type="button" className="button secondary" onClick={()=>updateRepair({})}>Add repair box</button>}
      </>}
      {tool==='adjust'&&selectedEdit&&<>
        {range('Brightness',selectedEdit.brightness??0,-.3,.3,.01,brightness=>editClip({brightness}))}
        {range('Contrast',selectedEdit.contrast??1,.55,1.6,.01,contrast=>editClip({contrast}))}
        {range('Saturation',selectedEdit.saturation??1,0,2,.01,saturation=>editClip({saturation}))}
        <button type="button" className="button secondary" onClick={()=>editClip({brightness:0,contrast:1,saturation:1})}>Reset colour</button>
      </>}
      {tool==='text'&&<>
        {titles.length>0&&<label>Title<select value={activeTitle} onChange={e=>setActiveTitle(Number(e.target.value))}>{titles.map((t,i)=><option key={i} value={i}>{t.text.slice(0,18)||'Text '+(i+1)}</option>)}</select></label>}
        {titles[activeTitle]&&<>
          <label>Text on video<input className="reel-text-entry" value={titles[activeTitle].text} maxLength={100} onChange={e=>editTitle({text:e.target.value})}/></label>
          <button type="button" className="button secondary" onClick={()=>setColourTray({index:activeTitle})}>Colour &amp; style</button>
          <details className="reel-text-timing"><summary>Timing &amp; position</summary>
          {trimNumber('Text starts',titles[activeTitle].start,0,Math.max(0,titles[activeTitle].end-.1),start=>editTitle({start}))}
          {trimNumber('Text ends',titles[activeTitle].end,titles[activeTitle].start+.1,total,end=>editTitle({end}))}
          <label>Text position<select value={titles[activeTitle].x!==undefined||titles[activeTitle].y!==undefined?'custom':titles[activeTitle].position} onChange={e=>{if(e.target.value!=='custom')editTitle({position:e.target.value as ReelText['position'],x:undefined,y:undefined})}}><option value="custom" disabled>Custom</option><option value="top">Top</option><option value="middle">Middle</option><option value="bottom">Bottom</option></select></label>
          </details>
          <button className="button secondary" type="button" onClick={()=>{invalidate(true);setTitles(v=>v.filter((_,i)=>i!==activeTitle));setActiveTitle(0);setColourTray(null)}}>Delete text</button>
        </>}
        <button className="button secondary" disabled={disabled||!main.length||titles.length>=8} type="button" onClick={newTitle}>Add text layer</button>
      </>}
      {tool==='volume'&&track==='main'&&selectedEdit&&<>
        {range('Clip volume '+Math.round(selectedEdit.volume*100)+'%',selectedEdit.volume,0,1,.01,volume=>editClip({volume}))}
        {overlay&&range('Original video sound '+Math.round(layout.mainVolume*100)+'%',layout.mainVolume,0,1,.01,mainVolume=>update({mainVolume}))}
      </>}
      {tool==='volume'&&track==='overlay'&&overlay&&<>
        {range('Talking overlay volume '+Math.round((layout.overlayVolume??1)*100)+'%',layout.overlayVolume??1,0,1.5,.01,overlayVolume=>update({overlayVolume}))}
        {range('Original video sound '+Math.round(layout.mainVolume*100)+'%',layout.mainVolume,0,1,.01,mainVolume=>update({mainVolume}))}
        {layout.mainVolume<1&&<button className="button secondary" type="button" disabled={disabled} onClick={()=>update({mainVolume:1})}>Restore original sound</button>}
        <p className="reel-preview-note">Mix your two video tracks here. If you extracted the original audio, adjust its separate track instead.</p>
      </>}
      {tool==='volume'&&track==='music'&&music&&range('Music volume '+Math.round(music.volume*100)+'%',music.volume,0,1,.01,volume=>updateMusic({volume}))}
      {tool==='speed'&&selectedEdit&&<label>Clip speed <select value={selectedEdit.speed} disabled={disabled} onChange={e=>editClip({speed:Number(e.target.value)})}>{[.5,.75,1,1.25,1.5,2].map(speed=><option key={speed} value={speed}>{speed}×</option>)}</select></label>}
    </section>}
    <div className="reel-tools-shell">
    <button type="button" className="reel-tools-page" aria-label="Scroll tools left" disabled={!dockEdges.left} onClick={()=>pageTools(-1)}><ChevronLeft size={19} aria-hidden="true"/></button>
    <nav ref={toolsDock} className={editingOverlay?'reel-tools-dock reel-tools-overlay':'reel-tools-dock'} aria-label="Reel editing tools" tabIndex={0} onKeyDown={e=>{
      if(e.target!==e.currentTarget||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
      e.preventDefault()
      if(e.key==='Home')e.currentTarget.scrollLeft=0
      else if(e.key==='End')e.currentTarget.scrollLeft=e.currentTarget.scrollWidth
      else pageTools(e.key==='ArrowLeft'?-1:1)
    }}>
      {!editingOverlay&&addMainTool}
      {track==='main'&&<>
        {knobs('Trim',<Scissors size={21}/>,mode('trim'),!active,tool==='trim')}
        {knobs('Split',<Film size={21}/>,()=>{stopPlayback();addPart(true)},!selectedEdit||main.length>=10||playhead<=selectedEdit.from+.09||playhead>=selectedEdit.to-.09)}
        {knobs('Volume',<Volume2 size={21}/>,mode('volume'),!active,tool==='volume')}
        {knobs('Extract audio',<Music2 size={21}/>,()=>void extract(false),!active||!!selectedEdit?.freeze||extracted.length>=5||detached(active?.id))}
        {knobs('Reduce noise',<Volume2 size={21}/>,()=>{const enabled=!selectedEdit?.denoise;editClip({denoise:enabled});setNotice(enabled?'Noise reduction applies to the clip audio in the exported preview.':'Noise reduction turned off.')},!active||!!selectedEdit?.freeze,!!selectedEdit?.denoise)}
        {knobs('Speed',<Gauge size={21}/>,mode('speed'),!active,tool==='speed')}
        {knobs('Transitions',<Layers2 size={21}/>,()=>{setSelectedJoin(null);mode('fade')()},main.length<2,tool==='fade')}
        {knobs('Canvas',<Square size={21}/>,mode('canvas'),false,tool==='canvas')}
        {knobs('Crop',<Crop size={21}/>,mode('crop'),!active,tool==='crop'||!!selectedEdit?.fill||(selectedEdit?.zoom??1)>1)}
        {knobs('Rotate',<RotateCw size={21}/>,()=>editClip({angle:(((selectedEdit?.angle??0)+90)%360) as ReelClipEdit['angle']}),!active)}
        {knobs('Mirror',<Layers2 size={21}/>,()=>editClip({mirror:!selectedEdit?.mirror}),!active,!!selectedEdit?.mirror)}
        {knobs('Freeze',<Square size={21}/>,freezeAt,!active||!!selectedEdit?.freeze||!!selectedEdit?.reverse||main.length>8)}
        {knobs('Stabilise',<Film size={21}/>,()=>{const enabled=!selectedEdit?.stabilize;editClip({stabilize:enabled});setNotice(enabled?'Stabilisation applies to this clip in the exported preview.':'Stabilisation turned off.')},!active||!!selectedEdit?.freeze,!!selectedEdit?.stabilize)}
        {knobs('Remove spot',<Crop size={21}/>,mode('repair'),!active,tool==='repair'||!!repair)}
        {knobs('Adjust',<SlidersHorizontal size={21}/>,mode('adjust'),!active,tool==='adjust')}
        {knobs('Duplicate',<Layers2 size={21}/>,()=>addPart(false),!active||main.length>=10)}
        {knobs('Reverse',<SkipBack size={21}/>,()=>editClip({reverse:!selectedEdit?.reverse}),!active,!!selectedEdit?.reverse)}
        {knobs('Earlier',<ArrowLeft size={21}/>,()=>active&&move(main.indexOf(active),-1),!active||main.indexOf(active)<1)}
        {knobs('Later',<ArrowLeft size={21} style={{transform:'rotate(180deg)'}}/>,()=>active&&move(main.indexOf(active),1),!active||main.indexOf(active)>=main.length-1)}
      </>}
      {track==='overlay'&&overlay&&<>
        <div role="group" aria-label="Essential overlay tools" className="reel-tool-group reel-overlay-essentials">
          {knobs('Cutout',<Eraser size={21}/>,()=>{invalidate();setNotice('');setCutout(v=>!v)},false,cutout)}
          {knobs('Position',<Move size={21}/>,mode('position'),false,tool==='position')}
          {knobs('Trim',<Scissors size={21}/>,mode('trim'),false,tool==='trim')}
          {knobs('Volume',<Volume2 size={21}/>,mode('volume'),false,tool==='volume')}
        </div>
        <div role="group" aria-label="Advanced overlay tools" className="reel-tool-group">
          {knobs('Mask',<Crop size={21}/>,mode('mask'),false,tool==='mask')}
          {knobs('Opacity',<Droplet size={21}/>,mode('opacity'),false,tool==='opacity')}
          {knobs('Keyframes',<Diamond size={21}/>,mode('motion'),!main.length,tool==='motion')}
          {knobs('Reduce noise',<AudioLines size={21}/>,()=>{const overlayDenoise=!layout.overlayDenoise;update({overlayDenoise});setNotice(overlayDenoise?'Noise reduction applies only to overlay audio in the exported preview.':'Overlay noise reduction turned off.')},false,!!layout.overlayDenoise)}
          {knobs('Extract audio',<Music2 size={21}/>,()=>void extract(true),extracted.length>=5||detached(overlay.id))}
        </div>
      </>}
      {track==='music'&&music&&<>
        {knobs('Trim',<Scissors size={21}/>,mode('trim'),false,tool==='trim')}
        {knobs('Volume',<Volume2 size={21}/>,mode('volume'),false,tool==='volume')}
      </>}
      {track==='audio'&&selectedAudio&&<>
        {knobs('Trim audio',<Scissors size={21}/>,mode('trim'),false,tool==='trim')}
        {knobs('Audio volume',<Volume2 size={21}/>,mode('volume'),false,tool==='volume')}
        {knobs('Duplicate audio',<Layers2 size={21}/>,duplicateAudio,extracted.length>=5)}
      </>}
      {editingOverlay?<div role="group" aria-label="Project tools" className="reel-tool-group">{addMainTool}{projectTools}</div>:projectTools}
    </nav>
    <button type="button" className="reel-tools-page" aria-label="Scroll tools right" disabled={!dockEdges.right} onClick={()=>pageTools(1)}><ChevronRight size={19} aria-hidden="true"/></button>
    </div>
    {!directVideoPicker&&<>
      <input className="visually-hidden" tabIndex={-1} ref={mainInput} type="file" aria-label="Add main clips" accept={mainMediaAccept+",.mp4,.mov,.m4v,.heic,.heif"} multiple onChange={e=>receiveVideo(e.currentTarget,false)}/>
      <input className="visually-hidden" tabIndex={-1} ref={overlayInput} type="file" aria-label="Add overlay" accept="video/*,.mp4,.mov,.m4v" onChange={e=>receiveVideo(e.currentTarget,true)}/>
    </>}
    <input hidden ref={musicInput} type="file" aria-label="Add music" accept="audio/*,.wav,.m4a,.mp3,.aac" onChange={e=>{const file=e.target.files?.[0];if(file)void addMusic(file);e.target.value=''}}/>
    {exportProgress&&(()=>{
      const masking=status==='Preparing overlay cutout.'
      const percent=masking?Math.max(exportProgress.percent??0,maskStage==='processing'?Math.floor(4+(maskProgress??0)*.12):2):exportProgress.percent??0
      const label=percent===100?'Export complete':exportProgress.phase==='finishing'?'Saving your video...':'Exporting your Reel'
      const eta=exportProgress.etaSeconds
      return <VideoTransfer layout="bar" label={label} percent={percent} eta={eta} progressLabel="Rendering progress" onCancel={exportProgress.phase==='finishing'?undefined:()=>job.current?.abort()}/>
    })()}
    {showDraftCaptions&&!rendered&&<div className="reel-output-backdrop"><section className="reel-output" aria-labelledby="reel-draft-captions-heading">
      <header><div><p className="reel-output-kicker">BEFORE EXPORT</p><h2 id="reel-draft-captions-heading">Synced captions</h2></div><button type="button" aria-label="Back to edit" className="reel-icon" disabled={disabled} onClick={()=>setShowDraftCaptions(false)}><X size={22}/></button></header>
      <p>Generate captions from your Reel’s audio. Check the text, then export once with captions.</p>
      {captionControls()}
      {status&&<p role="status">{status}</p>}{error&&<p role="alert">{error}</p>}
      {/^Captions:|Preparing caption audio/.test(status)&&<button type="button" onClick={()=>job.current?.abort()}>Cancel captions</button>}
      <button type="button" className="button secondary" disabled={disabled} onClick={()=>void prepareDraftCaptions()}>Generate synced captions (optional local speech model)</button><button type="button" className="button secondary" disabled={disabled} onClick={addManualCaption}>Add caption manually</button>
      {captions.length>0&&<div className="reel-captions">{captions.map((cap,i)=><label key={cap.id}>Caption {i+1} · {cap.start.toFixed(1)}s<input value={cap.text} disabled={disabled} onChange={e=>{const text=e.target.value;setCaptions(list=>list.map(x=>x.id===cap.id?{...x,text}:x))}}/></label>)}
      <button type="button" className="button secondary" disabled={disabled||!captions.some(c=>c.text.trim())} onClick={adjustCaptions}>Move or resize captions</button>
      <button type="button" className="button primary" disabled={disabled||!captions.some(c=>c.text.trim())} onClick={()=>{setShowDraftCaptions(false);void render()}}>Export with captions</button></div>}
    </section></div>}
    {rendered&&showOutput&&<div className="reel-output-backdrop"><section className="reel-output" aria-labelledby="reel-output-heading">
      <header><div><p className="reel-output-kicker">EXPORT COMPLETE</p><h2 id="reel-output-heading">Finished video</h2></div><button type="button" className="reel-icon" aria-label="Back to edit" disabled={disabled} onClick={()=>setShowOutput(false)}><X size={22}/></button></header>
      <div className="reel-output-screen"><video ref={outputVideo} src={rendered.url} controls playsInline/></div>
      <p className="reel-output-saved" data-saved={rendered.saved}>{rendered.saved?'Also saved in Library → Finished videos.':'Library save didn’t work. Download this copy now.'}</p>
      {status&&<p role="status">{status}</p>}{error&&<p role="alert">{error}</p>}{captions.length>0&&!captioned&&!status&&!error&&<p role="status">Captions ready. Edit the text below, then make a captioned copy.</p>}
      <div className="reel-output-actions" aria-label="Save finished video">
      <SaveToPhotos key={rendered.url} blob={rendered.blob} name={rendered.name} disabled={disabled}/><VideoDownload className="button secondary" href={rendered.url} download={rendered.name}><Download size={17}/>Download MP4</VideoDownload>
      </div>
      <div className="reel-output-done">
      <button type="button" className="button secondary" disabled={disabled} onClick={()=>void finishAndClear()}><Check size={17}/>Done &amp; clear editor</button>
      <p>Saves the editable Reel to Library. Your original clips stay untouched.</p></div>
      <div className="reel-output-caption-tools">
      {captions.some(c=>c.text.trim())&&<button type="button" className="button secondary" disabled={disabled} onClick={adjustCaptions}>Move or resize captions in editor</button>}
      {captions.length===0&&<button type="button" className="button secondary" disabled={disabled} onClick={()=>{addManualCaption();setShowOutput(false);setShowDraftCaptions(true)}}>Add caption manually</button>}
      {/^Captions:|Preparing caption audio/.test(status)&&<button type="button" onClick={()=>job.current?.abort()}>Cancel captions</button>}
      {!captioned&&<>{captionControls()}<button type="button" className="button secondary" disabled={disabled} onClick={()=>void workOnCaptions(false)}>Generate synced captions</button>
      {captions.length>0&&<div className="reel-captions">{captions.map((cap,i)=><label key={cap.id}>Caption {i+1} · {cap.start.toFixed(1)}s<input value={cap.text} disabled={disabled} onChange={e=>{const text=e.target.value;setCaptions(list=>list.map(x=>x.id===cap.id?{...x,text}:x))}}/></label>)}<button type="button" className="button secondary" disabled={disabled} onClick={()=>void workOnCaptions(true)}>Make MP4 with captions</button></div>}</>}
      </div>
      <p className="reel-output-quality">{reelExportPresets[rendered.preset].label} · No watermark added.</p>
    </section></div>}
  </section>
}
