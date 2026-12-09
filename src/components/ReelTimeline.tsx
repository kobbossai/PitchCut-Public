import {overlap30,transitionAt,type ReelFadePlan} from '../lib/reel-transitions'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Film, Music2, Layers2, Plus, Trash2, Type } from 'lucide-react'
import { editedLength, type ReelMedia } from '../lib/reel-edit'

type TrimBounds={from:number;to:number}
type TrimEdge='left'|'right'
type TimelineAsset=ReelMedia&{id:string;name:string;url:string}
export type ReelTrack='main'|'overlay'|'music'|'captions'|'audio'
export const timelineSpans=(clips:TimelineAsset[],fade:ReelFadePlan)=>{
  let end=0,previous=0
  return clips.map((clip,i)=>{
    const d=Math.max(2,Math.round(editedLength(clip)*30))/30
    const f=i>0?overlap30(transitionAt(fade,i-1),previous,d)/30:0
    const start=end-f;end=start+d;previous=d
    return {clip,start,end,d,fadeIn:f>0}
  })
}
export const reelTime=(n:number)=>Math.floor(n/60)+':'+(n%60).toFixed(1).padStart(4,'0')
export function Filmstrip({clip}:{clip:TimelineAsset}){
  const [shots,setShots]=useState<string[]>([])
  const from=clip.edit?.from??0,to=clip.edit?.to??clip.duration, reversed=!!clip.edit?.reverse
  useEffect(()=>{
    let alive=true, i=0
    const captured:string[]=[]
    const v=document.createElement('video'); v.preload='auto';v.muted=true;v.playsInline=true
    const c=document.createElement('canvas');c.width=80;c.height=48
    const ctx=c.getContext('2d'),times=[.10,.42,.76].map(x=>from+(to-from)*x)
    if(reversed)times.reverse()
    const finish=()=>{v.removeAttribute('src');v.load()}
    const advance=()=>{if(!alive)return;if(i>=times.length){finish();return}v.currentTime=times[i]}
    v.onseeked=()=>{
      if(!alive||!ctx||!v.videoWidth||!v.videoHeight)return
      const scale=Math.max(c.width/v.videoWidth,c.height/v.videoHeight), w=v.videoWidth*scale,h=v.videoHeight*scale
      ctx.drawImage(v,(c.width-w)/2,(c.height-h)/2,w,h)
      captured.push(c.toDataURL('image/jpeg',.55));setShots([...captured]);i++;advance()
    }
    v.onloadeddata=advance
    v.src=clip.url;v.load()
    const timeout=setTimeout(finish,8000)
    return ()=>{alive=false;clearTimeout(timeout);v.onseeked=null;v.onloadeddata=null;finish()}
  },[clip.url,from,to,reversed])
  return <span aria-hidden className="reel-filmstrip">{shots.length?shots.map((src,i)=><img key={i} src={src} alt=""/>):<Film size={15}/>}</span>
}
type Props={
  spans:ReturnType<typeof timelineSpans>; total:number; at:number; playing:boolean; track:ReelTrack;
  overlay:{name:string;start:number;duration:number}|null; music:{name:string;start:number;duration:number}|null; captions:number; extracted:{id:string;name:string;start:number;duration:number}[];activeAudio:string;onSelectAudio:(id:string,start:number)=>void;
  active:string|undefined; activeJoin?:number|null; onJoin:(index:number,start:number)=>void; onSeek:(at:number,manual?:boolean)=>void; onSelect:(id:string,start:number)=>void;
  deleteLabel:string;canDelete:boolean;onDelete:()=>void;onTrim:(id:string,bounds:TrimBounds,edge:TrimEdge)=>void;onPause:()=>void;onTrack:(track:ReelTrack)=>void; onAdd:(track:ReelTrack)=>void; disabled:boolean;nativeMainPicker?:ReactNode
}
export default function ReelTimeline(p:Props){
  const scroll=useRef<HTMLDivElement>(null), hold=useRef<{id:number;grab:number}|null>(null)
  const [spanWidth,setSpanWidth]=useState(320),[scrolled,setScrolled]=useState(0)
  const scale=Math.max(p.total>60?30:58,Math.min(260,(spanWidth-54)/Math.max(.2,p.total)))
  const runway=Math.max(spanWidth,p.total*scale+62), inset=12
  const markEvery=p.total>90?5:p.total>24?2:1
  const ticks=Array.from({length:Math.floor(p.total/markEvery)+1},(_,i)=>i*markEvery)
  useEffect(()=>{
    const el=scroll.current
    if(!el)return
    const size=()=>setSpanWidth(el.clientWidth)
    size()
    const ro=new ResizeObserver(size);ro.observe(el)
    return ()=>ro.disconnect()
  },[])
  useEffect(()=>{
    const el=scroll.current
    if(!el||hold.current)return
    const absolute=inset+p.at*scale, shown=absolute-el.scrollLeft
    if(shown>el.clientWidth-32||shown<inset){
      const next=shown<inset?Math.max(0,absolute-inset):Math.min(el.scrollWidth-el.clientWidth,absolute-el.clientWidth*.68)
      el.scrollLeft=next;setScrolled(el.scrollLeft)
    }
  },[p.at,scale])
  const seek=(t:number)=>{if(!p.disabled)p.onSeek(Math.max(0,Math.min(p.total,t)),true)}
  const moveHandle=(clientX:number)=>{
    const el=scroll.current,h=hold.current
    if(!el||!h)return
    const rect=el.getBoundingClientRect()
    const x=clientX-rect.left-h.grab
    if(x>rect.width-20)el.scrollLeft+=Math.min(45,Math.max(0,x-rect.width+24))
    else if(x<20)el.scrollLeft-=Math.min(45,Math.max(0,24-x))
    setScrolled(el.scrollLeft)
    seek((x+el.scrollLeft-inset)/scale)
  }
  const x=inset+p.at*scale-scrolled
  const trimming=useRef<{pointer:number;id:string;edge:TrimEdge;startX:number;startScroll:number;bounds:TrimBounds;clip:TimelineAsset;scale:number;next?:TrimBounds}|null>(null)
  const joinDrag=useRef<{pointer:number;index:number;x:number;scroll:number;clip:TimelineAsset;edge:TrimEdge;bounds:TrimBounds;next?:TrimBounds;dragged:boolean}|null>(null)
  const joinPointerHandled=useRef(0)
  const [edgePreview,setEdgePreview]=useState<{id:string;edge:TrimEdge;delta:number}|null>(null)
  const trimBounds=(clip:TimelineAsset,edge:TrimEdge,base:TrimBounds,delta:number):TrimBounds=>{
    const sourceChange=Math.round(delta*30)/30, reverse=!!clip.edit?.reverse
    if((edge==='left')!==reverse)return {...base,from:Math.max(0,Math.min(base.to-.1,base.from+sourceChange*(reverse?-1:1)))}
    return {...base,to:Math.min(clip.duration,Math.max(base.from+.1,base.to+sourceChange*(reverse?-1:1)))}
  }
  const makeTrim=(clip:TimelineAsset,edge:TrimEdge,x:number)=>{
    const base={from:clip.edit?.from??0,to:clip.edit?.to??clip.duration}
    return <button key={edge} type="button" className={'reel-trim-grip '+edge} style={{left:x}} disabled={p.disabled} aria-label={'Drag '+edge+' trim handle'}
      onPointerDown={e=>{if(e.button!==0)return;e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);p.onPause();trimming.current={pointer:e.pointerId,id:clip.id,edge,startX:e.clientX,startScroll:scroll.current?.scrollLeft??0,bounds:base,clip,scale};setEdgePreview({id:clip.id,edge,delta:0})}}
      onPointerMove={e=>{const drag=trimming.current;if(!drag||drag.pointer!==e.pointerId)return
        const speed=drag.clip.edit?.speed??1, reverse=!!drag.clip.edit?.reverse
        const change=e.clientX-drag.startX+(scroll.current?.scrollLeft??0)-drag.startScroll
        const next=trimBounds(drag.clip,edge,drag.bounds,change/drag.scale*speed)
        drag.next=next
        const old=(edge==='left')!==reverse?drag.bounds.from:drag.bounds.to
        const end=(edge==='left')!==reverse?next.from:next.to
        setEdgePreview({id:clip.id,edge,delta:(end-old)*(reverse?-1:1)/speed*drag.scale})}}
      onPointerUp={e=>{const drag=trimming.current;if(drag?.pointer!==e.pointerId)return;trimming.current=null;setEdgePreview(null);if(drag.next)p.onTrim(clip.id,drag.next,edge)}}
      onLostPointerCapture={()=>{trimming.current=null;setEdgePreview(null)}}
      onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();p.onPause();const next=trimBounds(clip,edge,base,e.key==='ArrowRight'?.1:-.1);p.onTrim(clip.id,next,edge)}}}/>
  }
  const add=(track:ReelTrack)=> <button type="button" aria-label={track==='main'?'Add main clips':track==='overlay'?'Add overlay':track==='music'?'Add music':'Caption tools'} className="reel-timeline-add" disabled={p.disabled} onClick={()=>p.onAdd(track)}><Plus size={15}/></button>
  // Draw a single visible boundary at the centre of an overlap. The
  // two source clips still overlap for preview/export, not on the filmstrip.
  const seamTime=(i:number)=>i>0&&i<p.spans.length?
    (p.spans[i-1].end+p.spans[i].start)/2:(i===0?0:p.total)
  return <section className="reel-timeline" aria-label="Editing tracks">
    <div className="reel-track-head">
      <span className="reel-timestamp">{reelTime(p.at)} / {reelTime(p.total)}</span>
      <div className="reel-track-tabs" aria-label="Timeline tracks">
      <button type="button" title="Main video" aria-label="Main video track" aria-pressed={p.track==='main'} onClick={()=>p.onTrack('main')}><Film size={16}/><span>Main</span></button>
      <button type="button" title="Overlay" aria-label="Overlay track" aria-pressed={p.track==='overlay'} onClick={()=>p.onTrack('overlay')}><Layers2 size={16}/><span>Overlay</span></button>
      <button type="button" title="Music" aria-label="Music track" aria-pressed={p.track==='music'} onClick={()=>p.onTrack('music')}><Music2 size={16}/><span>Music</span></button>
      {p.extracted.length>0&&<button type="button" aria-label="Extracted audio track" aria-pressed={p.track==='audio'} onClick={()=>p.onTrack('audio')}><Music2 size={16}/><span>Audio</span></button>}
      {p.captions>0&&<button type="button" title="Captions" aria-label="Caption track" onClick={()=>p.onTrack('captions')}><Type size={16}/><span>Text</span></button>}
      </div>
      <button type="button" className="reel-track-delete" aria-label={p.deleteLabel} title={p.deleteLabel} disabled={p.disabled||!p.canDelete} onClick={p.onDelete}><Trash2 size={17}/><span>Delete</span></button>
    </div>
    <div className="reel-reel-scroll">
      {p.total>0&&(hold.current||(x>=2&&x<=spanWidth-2))&&<div className="reel-playhead" role="slider" aria-label="Playhead" aria-valuemin={0} aria-valuemax={p.total} aria-valuenow={Math.min(p.total,p.at)} aria-valuetext={reelTime(p.at)} aria-disabled={p.disabled||undefined} tabIndex={p.disabled?-1:0} style={{left:Math.max(2,Math.min(spanWidth-2,x))}}
        onPointerDown={e=>{if(p.disabled||e.button!==0)return;e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);hold.current={id:e.pointerId,grab:e.clientX-e.currentTarget.getBoundingClientRect().left-e.currentTarget.clientWidth/2};seek(p.at)}}
        onPointerMove={e=>{if(hold.current?.id===e.pointerId)moveHandle(e.clientX)}}
        onLostPointerCapture={()=>{hold.current=null}}
        onKeyDown={e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();seek(e.key==='Home'?0:e.key==='End'?p.total:p.at+(e.key==='ArrowRight'?.25:-.25))}}}/>}
      <div className="reel-scroll" ref={scroll} data-testid="reel-timeline-scroll" tabIndex={0} aria-label="Scrub timeline" onKeyDown={e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();seek(p.at+(e.key==='ArrowRight'?.25:-.25))}}} onScroll={e=>setScrolled(e.currentTarget.scrollLeft)}>
        <div className="reel-runway" style={{width:runway,marginLeft:inset}}>
          <div className="reel-ticks" onClick={e=>seek((e.clientX-e.currentTarget.getBoundingClientRect().left)/scale)}>{ticks.map(n=><span key={n} style={{left:n*scale}}>{reelTime(n)}</span>)}</div>
          <div className="reel-lane reel-lane-main">
            {p.spans.map(({clip,start},i)=>{
              const selected=p.track==='main'&&p.active===clip.id, draggable=selected&&!clip.edit?.freeze
              const origin=seamTime(i)*scale, width=Math.max(8,(seamTime(i+1)-seamTime(i))*scale), edge=edgePreview?.id===clip.id?edgePreview:null
              const left=Math.max(0,origin+(edge?.edge==='left'?edge.delta:0))
              const right=origin+width+(edge?.edge==='right'?edge.delta:0)
              return <div key={clip.id} className="reel-span">
                <button title={clip.name} aria-label={clip.name} aria-pressed={selected} type="button" className="reel-film" disabled={p.disabled} style={{left,width:Math.max(8,right-left)}} onClick={()=>p.onSelect(clip.id,start)}><Filmstrip clip={clip}/></button>
                {draggable&&<>{makeTrim(clip,'left',left)}{makeTrim(clip,'right',Math.max(left+8,right))}</>}
              </div>
            })}
            {p.spans.map((span,i)=>i>0&&<button key={'join-'+span.clip.id} type="button" className="reel-join-control"
               style={{left:seamTime(i)*scale}} disabled={p.disabled}
               aria-label={'Transition between clips '+i+' and '+(i+1)} title={span.fadeIn?'Edit transition. Drag to trim.':'Add transition. Drag to trim.'} data-faded={span.fadeIn} data-open={p.activeJoin===i} aria-haspopup="dialog" aria-expanded={p.activeJoin===i}
               onPointerDown={e=>{
                 if(e.button!==0||p.disabled)return
                 const incoming=p.track==='main'&&p.active===span.clip.id
                 const clip=incoming?span.clip:p.spans[i-1].clip,edge:TrimEdge=incoming?'left':'right'
                 joinDrag.current={pointer:e.pointerId,index:i,x:e.clientX,scroll:scroll.current?.scrollLeft??0,clip,edge,
                   bounds:{from:clip.edit?.from??0,to:clip.edit?.to??clip.duration},dragged:false}
                 e.currentTarget.setPointerCapture(e.pointerId)
               }}
               onPointerMove={e=>{
                 const drag=joinDrag.current
                 if(!drag||drag.pointer!==e.pointerId||drag.index!==i||drag.clip.edit?.freeze)return
                 const delta=e.clientX-drag.x+(scroll.current?.scrollLeft??0)-drag.scroll
                 if(!drag.dragged&&Math.abs(delta)<7)return
                 if(!drag.dragged){drag.dragged=true;p.onPause()}
                 const speed=drag.clip.edit?.speed??1,reverse=!!drag.clip.edit?.reverse
                 const next=trimBounds(drag.clip,drag.edge,drag.bounds,delta/scale*speed)
                 drag.next=next
                 const field=(drag.edge==='left')!==reverse?'from':'to'
                 setEdgePreview({id:drag.clip.id,edge:drag.edge,delta:(next[field]-drag.bounds[field])*(reverse?-1:1)/speed*scale})
               }}
               onPointerUp={e=>{
                 const drag=joinDrag.current
                 if(!drag||drag.pointer!==e.pointerId)return
                 joinDrag.current=null;setEdgePreview(null)
                 joinPointerHandled.current=Date.now()
                 if(drag.dragged){if(drag.next)p.onTrim(drag.clip.id,drag.next,drag.edge)}
                 else window.setTimeout(()=>p.onJoin(i,span.start),35)
               }}
               onPointerCancel={()=>{joinDrag.current=null;joinPointerHandled.current=Date.now();setEdgePreview(null)}}
               onLostPointerCapture={()=>{joinDrag.current=null;setEdgePreview(null)}}
               onClick={()=>{if(Date.now()-joinPointerHandled.current>500)p.onJoin(i,span.start)}}>
               {span.fadeIn&&<span aria-hidden="true" className="reel-join-range" style={{width:Math.max(22,(p.spans[i-1].end-span.start)*scale)}}/>}
               <span aria-hidden="true" className="reel-join-mark">{span.fadeIn?<Layers2 size={12}/>:null}</span>
            </button>)}
            <span className="reel-lane-plus" style={{left:p.total*scale+3}}>{p.nativeMainPicker??add('main')}</span>
          </div>
          <div className="reel-lane">
            {p.overlay?<button type="button" className="reel-seg overlay" disabled={p.disabled} style={{left:p.overlay.start*scale,width:Math.max(58,p.overlay.duration*scale)}} onClick={()=>{p.onTrack('overlay');seek(p.overlay!.start)}}>{p.overlay.name}</button>:<button type="button" className="reel-empty-track" disabled={p.disabled} onClick={()=>p.onAdd('overlay')}><Plus size={13}/> Add overlay</button>}
          </div>
          <div className="reel-lane">
            {p.music?<button type="button" className="reel-seg music" disabled={p.disabled} style={{left:p.music.start*scale,width:Math.max(58,p.music.duration*scale)}} onClick={()=>{p.onTrack('music');seek(p.music!.start)}}>{p.music.name}</button>:<button type="button" className="reel-empty-track" disabled={p.disabled} onClick={()=>p.onAdd('music')}><Plus size={13}/> Add music</button>}
          </div>
          {p.extracted.map(c=><div className="reel-lane" key={c.id}><button type="button" className="reel-seg music" aria-pressed={p.track==='audio'&&p.activeAudio===c.id} style={{left:c.start*scale,width:Math.max(58,c.duration*scale)}} onClick={()=>p.onSelectAudio(c.id,c.start)}>{c.name}</button></div>)}
          {p.captions>0&&<div className="reel-lane"><button type="button" className="reel-seg captions" style={{width:Math.max(75,p.total*scale)}} onClick={()=>p.onTrack('captions')}>{p.captions} captions</button></div>}
        </div>
      </div>
    </div>
  </section>
}

