import {reelTextStyle,type ReelTextStyle,type ReelCaptionLook} from './reel-text-style'
import {reelCaptionAss} from './reel-karaoke'
import {exportTransition,overlap30,transitionAt,type ReelFadePlan} from './reel-transitions'
import { fetchFile } from '@ffmpeg/util'
import { FFFSType } from '@ffmpeg/ffmpeg'
import { getEngine, stopVideoEngine, type Caption } from './video'
import { captionOverlayFilter, prepareCaptionOverlays } from './export-rules'

export type ReelMedia = { blob: Blob; duration: number; width: number; height: number; edit?: ReelClipEdit }

export type ReelClipEdit = { from:number; to:number; speed:number; volume:number; angle:0|90|180|270; reverse:boolean; fill:boolean; zoom?:number; mirror?:boolean; freeze?:number; brightness?:number; contrast?:number; saturation?:number; stabilize?:boolean; denoise?:boolean; repair?:ReelRepair }
export type ReelRepair={x:number;y:number;width:number;height:number}
export const initialRepair:ReelRepair={x:.5,y:.5,width:.12,height:.12}
export function repairFilter(box:ReelRepair|undefined, width:number,height:number){
  if(!box||!Object.values(box).every(Number.isFinite))return ''
  const w=even(width*Math.min(.3,Math.max(.03,box.width)))
  const h=even(height*Math.min(.3,Math.max(.03,box.height)))
  const x=Math.max(4,Math.min(width-w-4,even(width*box.x-w/2)))
  const y=Math.max(4,Math.min(height-h-4,even(height*box.y-h/2)))
  return 'delogo=x='+x+':y='+y+':w='+w+':h='+h+':show=0,'
}
export const defaultClipEdit=(duration:number):ReelClipEdit=>({from:0,to:duration,speed:1,volume:1,angle:0,reverse:false,fill:false})
export const editedLength=(item:ReelMedia)=>{const e=item.edit??defaultClipEdit(item.duration);return e.freeze??((e.to-e.from)/e.speed)}

export type ReelMask = { bytes: Uint8Array<ArrayBuffer>; width: number; height: number; fps: number; ready?: Uint8Array }
export type ReelShape = 'none' | 'rectangle' | 'oval'
export type ReelLayout = { x: number; y: number; size: number; start: number; mainVolume: number; overlayVolume?: number; overlayFrom?:number; overlayTo?:number; opacity?:number; cutoutOpacity?:number; shape?:ReelShape; overlayDenoise?:boolean; motion?:ReelPoint[] }
export type ReelPoint = { t:number;x:number;y:number }
type Axis = 'x'|'y'
const pointsFor=(l:ReelLayout):ReelPoint[]=>{
  const keys=(l.motion??[]).filter(p=>Number.isFinite(p.t)&&p.t>=0&&p.t<=600&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1).slice(0,12).sort((a,b)=>a.t-b.t)
  return [...new Map([{t:0,x:l.x,y:l.y},...keys].map(p=>[p.t,p])).values()]
}
export function overlayPosition(l:ReelLayout,t:number){
  const pts=pointsFor(l)
  const next=pts.findIndex(p=>p.t>t)
  if(next===-1) return pts[pts.length-1]
  if(next===0) return pts[0]
  const a=pts[next-1],b=pts[next],f=(t-a.t)/(b.t-a.t)
  return {x:a.x+f*(b.x-a.x),y:a.y+f*(b.y-a.y)}
}
function motionExpression(l:ReelLayout,axis:Axis,pixels:number,start:number){
  const pts=pointsFor(l)
  let expr=sec(pts[pts.length-1][axis]*pixels)
  for(let i=pts.length-2;i>=0;i--){
    const a=pts[i],b=pts[i+1],left=sec((a[axis])*pixels),delta=sec((b[axis]-a[axis])*pixels)
    expr='if(lt(t,'+sec(start+b.t)+'),'+left+'+('+delta+')*clip((t-'+sec(start+a.t)+')/'+sec(b.t-a.t)+',0,1),'+expr+')'
  }
  return "'"+expr+"'"
}
export type ReelMusic = { blob:Blob; duration:number; from:number; to:number; start:number; volume:number }
export type DetachedAudio = ReelMusic & {id:string;name:string;sourceId:string;fromClipId:string;sourceVolume:number}
export async function extractReelAudio(item:ReelMedia,e:ReelClipEdit,status:(s:string)=>void){
  if(e.freeze)throw new Error('A freeze frame has no clip audio.')
  if(e.reverse&&e.to-e.from>12)throw new Error('Trim reversed clips to 12 seconds or less before extracting.')
  const ff=await getEngine(), file='detach-'+crypto.randomUUID(),out=file+'.wav'
  try{
    await ff.writeFile(file,await fetchFile(item.blob))
    status('Extracting clip audio…')
    const chain='atrim=start='+sec(e.from)+':end='+sec(e.to)+',asetpts=PTS-STARTPTS,'+(e.reverse?'areverse,':'')+(e.denoise?'afftdn=nr=14:nf=-28,':'')+'atempo='+e.speed
    if(await ff.exec(['-i',file,'-map','0:a:0','-af',chain,'-ar','48000','-ac','2','-c:a','pcm_s16le',out]))throw new Error('No audio could be read from this clip.')
    const bytes=await ff.readFile(out)
    if(typeof bytes==='string'||bytes.byteLength<=100)throw new Error('This clip has no audio to extract.')
    return new Blob([new Uint8Array(bytes).buffer],{type:'audio/wav'})
  }finally{
    await ff.deleteFile(file).catch(()=>undefined);await ff.deleteFile(out).catch(()=>undefined)
  }
}
// Read large inputs through a Blob-backed mount, rather than copying the full
// video into WASM. This extracts a bounded mono preview only; export is unchanged.
export async function extractLongPreviewAudio(blob:Blob):Promise<Blob|null>{
  const ff=await getEngine(),folder='/preview-'+crypto.randomUUID(),out=folder+'.wav'
  let mounted=false,missing=false
  const log=({message}:{message:string})=>{if(/matches no streams|does not contain any stream/i.test(message))missing=true}
  try{
    await ff.createDir(folder)
    mounted=await ff.mount(FFFSType.WORKERFS,{blobs:[{name:'media',data:blob}]},folder)
    if(!mounted)throw new Error('The original sound couldn’t be opened for preview.')
    ff.on('log',log)
    const status=await ff.exec(['-i',folder+'/media','-map','0:a:0','-t','240','-vn','-sn','-dn','-ar','32000','-ac','1','-c:a','pcm_s16le',out],25000)
    if(status){if(missing)return null;throw new Error('The original sound couldn’t be prepared for preview.')}
    const bytes=await ff.readFile(out)
    if(typeof bytes==='string'||bytes.length<=100||bytes.length>16*1024*1024)throw new Error('Preview audio is unavailable.')
    return new Blob([new Uint8Array(bytes).buffer],{type:'audio/wav'})
  }finally{
    ff.off('log',log)
    if(mounted)await ff.unmount(folder).catch(()=>undefined)
    await ff.deleteDir(folder).catch(()=>undefined)
    await ff.deleteFile(out).catch(()=>undefined)
  }
}
export type ReelText={text:string;start:number;end:number;position:'top'|'middle'|'bottom'} & ReelTextStyle
export type ReelFormat = '9:16' | '4:5' | '1:1' | '16:9'
export const reelFormats: Record<ReelFormat, [number, number]> = { '9:16': [720, 1280], '4:5': [720, 900], '1:1': [720, 720], '16:9': [1280, 720] }
export const reelExportPresets = {
  '1080-30': {label:'1080p / 30 fps',scale:1.5,fps:30},
  '1080-60': {label:'1080p / 60 fps',scale:1.5,fps:60},
  '4k-30': {label:'4K / 30 fps',scale:3,fps:30},
} as const
export type ReelExportPreset=keyof typeof reelExportPresets
export function reelExportGuard(preset:ReelExportPreset,main:ReelMedia[],overlay:ReelMedia|null,mobile:boolean){
  if(preset!=='4k-30')return ''
  if(main.length!==1||overlay||main[0].edit?.reverse||main[0].edit?.freeze||main[0].edit?.stabilize)return '4K currently supports a single clip without an overlay, Reverse, Freeze or Stabilise. Choose 1080p for this project.'
  const maxSeconds=mobile?6:15,maxMB=mobile?40:100
  if(editedLength(main[0])>maxSeconds||main[0].blob.size>maxMB*1024*1024)return '4K currently supports up to '+maxSeconds+' seconds and original files up to '+maxMB+' MB. Choose 1080p for this project.'
  return ''
}
const sec = (n: number) => n.toFixed(6)
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
export function overlayBox(width: number, height: number, aspect: number, target: ReelLayout) {
  const w = even(Math.min(width * target.size, height * aspect))
  const h = even(Math.min(height, w / aspect))
  return { w, h, x: even((width-w)*target.x+2)-2, y: even((height-h)*target.y+2)-2 }
}
function alphaForOverlay(mask: ReelMask | null, layout: ReelLayout): ReelMask | null {
  const opacity = typeof layout.opacity === 'number' && Number.isFinite(layout.opacity) ? Math.max(0,Math.min(1,layout.opacity)) : 1
  const shape = layout.shape ?? 'none'
  if (shape === 'none' && opacity === 1) return mask
  const width = mask?.width ?? 160, height = mask?.height ?? 160, fps = mask?.fps ?? 30
  const pixels = width * height
  const map = new Uint8Array(pixels)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const nx = (x + .5) / width, ny = (y + .5) / height
    const inside = shape === 'rectangle'
      ? nx >= .12 && nx <= .88 && ny >= .12 && ny <= .88
      : shape === 'oval'
        ? ((nx - .5) / .48) ** 2 + ((ny - .5) / .48) ** 2 <= 1
        : true
    map[y * width + x] = inside ? 1 : 0
  }
  const bytes = new Uint8Array(mask?.bytes.length ?? pixels)
  if (mask) {
    // Multiply the person alpha by the shape and opacity, preserving soft edges.
    for (let offset = 0; offset < bytes.length; offset += pixels) {
      for (let i = 0; i < pixels; i++) {
        bytes[offset + i] = map[i] ? Math.round(mask.bytes[offset + i] * opacity) : 0
      }
    }
  } else {
    const value = Math.round(255 * opacity)
    for (let i = 0; i < pixels; i++) bytes[i] = map[i] ? value : 0
  }
  return { bytes, width, height, fps }
}
export type ReelRenderProgress = { phase:'preparing'|'rendering'|'finishing'; percent?:number; etaSeconds?:number }
async function runReel(main: ReelMedia[], overlay: ReelMedia | null, mask: ReelMask | null, format: ReelFormat, fades: ReelFadePlan, layout: ReelLayout, status: (s:string)=>void, music:ReelMusic|null=null, titles:ReelText[] = [], extracted:DetachedAudio[] = [], preset:ReelExportPreset = '1080-30', progress?: (event:ReelRenderProgress)=>void, signal?:AbortSignal, captions:ReadonlyArray<Caption>=[], audioOnly=false,captionLook?:ReelCaptionLook) {
  if (!main.length || main.length > 10) throw new Error('Add 1 to 10 main clips.')
  const [previewW,previewH] = reelFormats[format]
  const guard=reelExportGuard(preset,main,overlay,false)
  if(guard)throw new Error(guard)
  const {fps,scale:factor}=reelExportPresets[preset]
  const width=previewW*factor,height=previewH*factor
  signal?.throwIfAborted()
  let rejectLoad: ((reason?:unknown)=>void)|undefined
  const cancelLoad=()=>rejectLoad?.(signal?.reason)
  const beganExport=performance.now()
  let overall=0,estimated:number|undefined
  const report=(phase:ReelRenderProgress['phase'],value:number)=>{
    const percent=Math.max(overall,Math.min(99,Math.floor(value)))
    if(percent===overall)return
    overall=percent
    const elapsed=(performance.now()-beganExport)/1000
    // Estimate the entire job, not the current FFmpeg command. No ETA for
    // startup or the few remaining file operations.
    const rough=elapsed*(100-percent)/percent
    estimated=elapsed>=2&&percent>=8&&percent<97&&Number.isFinite(rough)?
      (estimated===undefined?rough:.72*estimated+.28*rough):undefined
    progress?.({phase,percent,etaSeconds:estimated===undefined?undefined:Math.max(1,Math.ceil(Math.min(estimated,86400)))})
  }
  const loading=getEngine()
  let ff:Awaited<typeof loading>
  if(signal){
    signal.addEventListener('abort',cancelLoad,{once:true})
    try{ff=await Promise.race([loading,new Promise<never>((_,reject)=>{rejectLoad=reject})])}
    finally{signal.removeEventListener('abort',cancelLoad)}
    signal.throwIfAborted()
  }else ff=await loading
  const cancel=()=>stopVideoEngine(ff)
  signal?.addEventListener('abort',cancel,{once:true})
  const key = 'reel-'+crypto.randomUUID()
  const files = new Set<string>()
  let captionFontsDir:string|undefined
  const own = (s:string) => { const n = key+'-'+s; files.add(n); return n }
  const normalized: { path:string; duration:number; audio:boolean }[] = []
  let directMain:{args:string[];filters:string[]}|null=audioOnly?{args:[],filters:[]}:null
  // Bounded two-clip cuts only. Keep the original single clip path and
  // preserve the established preparation path for every advanced project.
  const directTwo=main.length===2&&preset==='1080-30'&&format==='9:16'&&
    !overlay&&!mask&&!music&&!titles.length&&!extracted.length&&transitionAt(fades,0)==='none'&&
    main.reduce((n,item)=>n+item.blob.size,0)<=64*1024*1024&&
    main.reduce((n,item)=>n+editedLength(item),0)<=20&&main.every(item=>{
      const e=item.edit??defaultClipEdit(item.duration)
      return item.blob.type==='video/mp4'&&item.duration>0&&item.duration<=30&&
        item.width>0&&item.width<=1920&&item.height>0&&item.height<=1920&&
        e.speed===1&&e.angle===0&&!e.mirror&&(e.zoom??1)===1&&
        e.brightness===undefined&&e.contrast===undefined&&e.saturation===undefined&&
        !e.freeze&&!e.reverse&&!e.stabilize&&!e.denoise&&!e.repair
    })
  let messages:string[] = []
  const log = ({message}:{message:string}) => { messages.push(message) }
  ff.on('log',log)
  const writeMedia = async (item:ReelMedia,i:number) => {
    const file = own('input-'+i)
    await ff.writeFile(file,await fetchFile(item.blob))
    messages=[]
    await ff.exec(['-hide_banner','-i',file])
    return {file, audio:messages.some(x=>/Stream #0:\d+[^\n]*:\s*Audio:/m.test(x))}
  }
  const run = async (args:string[], label:string, seconds:number, phase:'preparing'|'rendering', low:number, high:number) => {
    messages=[]
    const measure=({message}:{message:string})=>{
      const match=message.match(/out_time_us=(\d+)/)
      if(!match)return
      const completed=Math.min(1,Number(match[1])/1e6/seconds)
      report(phase,low+(high-low)*completed)
    }
    report(phase,low)
    ff.on('log',measure)
    try {
      if(await ff.exec(['-nostats','-stats_period','0.4','-progress','pipe:1',...args]))
        throw new Error(label+' '+messages.filter(x=>/Error|Invalid|Failed|Conversion failed/i.test(x)).slice(-2).join(' '))
      report(phase,high)
    } finally { ff.off('log',measure) }
  }
  const prepStart=mask?17:4
  const units=main.map(item=>Math.max(2/fps,editedLength(item)))
  const sum=units.reduce((a,b)=>a+b,0)
  let preparedUnits=0
  report('preparing',prepStart)
  try {
    for(const [i,item] of main.entries()) {
      const low=prepStart+(55-prepStart)*preparedUnits/sum
      preparedUnits+=units[i]
      const high=prepStart+(55-prepStart)*preparedUnits/sum
      status('Preparing main clip '+(i+1)+' of '+main.length)
      const e=item.edit??defaultClipEdit(item.duration)
      if(e.reverse && e.to-e.from>12)throw new Error('Trim reversed clips to 12 seconds or less before exporting.')
      const d = Math.max(2,Math.round(editedLength(item)*fps))/fps
      const input=await writeMedia(item,i), audio=input.audio&&!e.freeze
      const rotate=e.angle===90?'transpose=clock,':e.angle===180?'hflip,vflip,':e.angle===270?'transpose=cclock,':''
      const zoom=Math.max(1,Math.min(2.5,e.zoom??1))
      const zoomFilter=zoom>1?',scale='+2*Math.round(width*zoom/2)+':'+2*Math.round(height*zoom/2)+':flags=bicubic,crop='+width+':'+height:''
      const scale='scale='+width+':'+height+':force_original_aspect_ratio='+(e.fill?'increase':'decrease')+':force_divisible_by=2,'+(e.fill?'crop='+width+':'+height:'pad='+width+':'+height+':(ow-iw)/2:(oh-ih)/2')
      const bounds='start='+sec(e.from)+':end='+sec(e.to)
      const look=(e.brightness!==undefined||e.contrast!==undefined||e.saturation!==undefined)?'eq=brightness='+(e.brightness??0)+':contrast='+(e.contrast??1)+':saturation='+(e.saturation??1)+',':''
      const stabilizer=e.stabilize&&!e.freeze?'deshake=rx=24:ry=24:edge=mirror:blocksize=8:contrast=90,':''
      const still=e.freeze?'trim=end_frame=1,':''
      const hold=e.freeze?sec(e.freeze):'0.2'
      const vf='trim='+bounds+',setpts=(PTS-STARTPTS)/'+e.speed+','+rotate+(e.mirror?'hflip,':'')+scale+zoomFilter+',setsar=1,fps='+fps+',format=yuv420p,'+stabilizer+repairFilter(e.repair,width,height)+look+still+(e.reverse&&!e.freeze?'reverse,':'')+'tpad=stop_mode=clone:stop_duration='+hold+',trim=duration='+sec(d)+',setpts=PTS-STARTPTS'
      const af=(audio?'atrim='+bounds+',asetpts=PTS-STARTPTS,'+(e.reverse?'areverse,':'')+(e.denoise?'afftdn=nr=14:nf=-28,':'')+'atempo='+e.speed+',volume='+e.volume+',':'')+'aresample=48000,aformat=channel_layouts=stereo,apad'
      if(audioOnly){
        const direct=directMain!
        const stream=direct.args.filter(arg=>arg==='-i').length
        const directAudio=directTwo||(main.length===1&&!e.freeze&&!e.reverse&&!e.stabilize)
        if(directAudio){
          direct.args.push(...(audio?['-i',input.file]:['-f','lavfi','-i','anullsrc=r=48000:cl=stereo']))
          direct.filters.push('['+stream+':a:0]'+af+',atrim=duration='+sec(d)+',asetpts=PTS-STARTPTS[a'+i+']')
        }else{
          // The visual path prepares this clip's AAC alongside each H.264
          // intermediate. Match that audio normalization without encoding video.
          const prepared=own('caption-audio-'+i+'.m4a')
          await run(['-i',input.file,...(audio?[]:['-f','lavfi','-i','anullsrc=r=48000:cl=stereo']),
            '-map',audio?'0:a:0':'1:a:0','-vn','-af',af,'-t',sec(d),'-c:a','aac','-b:a','192k',prepared],
            'Could not prepare Reel audio track '+(i+1)+'.',d,'preparing',low,high)
          direct.args.push('-i',prepared)
          direct.filters.push('['+stream+':a:0]asetpts=PTS-STARTPTS[a'+i+']')
        }
        // The direct audio mix still opens the original input at final execution.
        // Keep it until the job cleanup, just like the direct video export.
        if(!directAudio||!audio){
          await ff.deleteFile(input.file).catch(()=>undefined);files.delete(input.file)
        }
        normalized.push({path:input.file,duration:d,audio})
        continue
      }
      if(main.length===1&&!e.freeze&&!e.reverse&&!e.stabilize){
        // Avoid lossy H.264/AAC normalization on the ordinary single-clip
        // path. Complex and multi-clip projects keep their existing pipeline.
        directMain={
          args:['-i',input.file,...(audio?[]:['-f','lavfi','-i','anullsrc=r=48000:cl=stereo'])],
          filters:['[0:v:0]'+vf+',settb=1/'+fps+',setpts=PTS-STARTPTS[v0]','['+(audio?'0':'1')+':a:0]'+af+'[a0]']
        }
        normalized.push({path:input.file,duration:d,audio:input.audio})
        continue
      }
      if(directTwo){
        directMain??={args:[],filters:[]}
        const stream=directMain.args.filter(arg=>arg==='-i').length
        directMain.args.push('-i',input.file,...(audio?[]:['-f','lavfi','-i','anullsrc=r=48000:cl=stereo']))
        directMain.filters.push('['+stream+':v:0]'+vf+',settb=1/'+fps+',setpts=PTS-STARTPTS[v'+i+']',
          '['+(audio?stream:stream+1)+':a:0]'+af+',atrim=duration='+sec(d)+',asetpts=PTS-STARTPTS[a'+i+']')
        normalized.push({path:input.file,duration:d,audio:input.audio})
        continue
      }
      const output=own('main-'+i+'.mp4')
      await run(['-i',input.file,...(audio?[]:['-f','lavfi','-i','anullsrc=r=48000:cl=stereo']),'-map','0:v:0','-map',audio?'0:a:0':'1:a:0','-vf',vf,'-af',af,'-t',sec(d),'-c:v','libx264','-preset','ultrafast','-crf','18','-c:a','aac','-b:a','192k',output],'Could not prepare main clip '+(i+1)+'.',d,'preparing',low,high)
      await ff.deleteFile(input.file).catch(()=>undefined); files.delete(input.file)
      normalized.push({path:output,duration:d,audio:input.audio})
    }
    report('preparing',directMain?prepStart+2:56)
    status('Preparing export tracks')
    const args=directMain?.args??normalized.flatMap(x=>['-i',x.path]), f=directMain?.filters??[]
    const nextInput=()=>args.filter(arg=>arg==='-i').length
    if(!directMain)normalized.forEach((_,i)=>{
      f.push('['+i+':v]fps='+fps+',format=yuv420p,settb=1/'+fps+',setpts=PTS-STARTPTS[v'+i+']','['+i+':a]asetpts=PTS-STARTPTS[a'+i+']')
    })
    let d=normalized[0].duration, v='v0', a='a0'
    for(let i=1;i<normalized.length;i++){
      const n=normalized[i].duration, kind=transitionAt(fades,i-1), frames=overlap30(kind,normalized[i-1].duration,n)*(fps/30)
      if(kind!=='none' && frames>0) {
        const overlap=frames/fps
        if(!audioOnly)f.push('['+v+'][v'+i+']xfade=transition='+exportTransition(kind)+':duration='+sec(overlap)+':offset='+sec(d-overlap)+'[vf'+i+']')
        f.push('['+a+'][a'+i+']acrossfade=d='+sec(overlap)+'[af'+i+']')
        d+=n-overlap
      } else {
        if(audioOnly)f.push('['+a+'][a'+i+']concat=n=2:v=0:a=1[af'+i+']')
        else f.push('['+v+']['+a+'][v'+i+'][a'+i+']concat=n=2:v=1:a=1[vc'+i+'][af'+i+']',
          '[vc'+i+']fps='+fps+',format=yuv420p,settb=1/'+fps+',setpts=PTS-STARTPTS[vf'+i+']')
        d+=n
      }
      v='vf'+i;a='af'+i
    }
    const alpha = !audioOnly && overlay ? alphaForOverlay(mask,layout) : null
    if(overlay) {
      const i=nextInput(), input=await writeMedia(overlay,i)
      args.push('-i',input.file)
      const at=Math.max(0, Math.min(layout.start,d-1/fps)), from=layout.overlayFrom??0, length=Math.min((layout.overlayTo??overlay.duration)-from,d-at)
      const trim='start='+sec(from)+':end='+sec(from+length)
      if(!audioOnly){
      const b=overlayBox(width,height,overlay.width/overlay.height,layout)
      const fit='scale='+b.w+':'+b.h+':flags=bicubic,setsar=1'
      if(alpha){
        const m=own('mask.raw'); await ff.writeFile(m,alpha.bytes)
        args.push('-f','rawvideo','-pixel_format','gray','-video_size',alpha.width+'x'+alpha.height,'-framerate',String(alpha.fps),'-i',m)
        f.push('['+i+':v]'+'fps='+fps+',trim='+trim+',setpts=PTS-STARTPTS,'+fit+',format=yuv420p[ovcolor]')
        const hold = mask ? .2 : from + length + .2
        f.push('['+(i+1)+':v]'+'format=gray,tpad=stop_mode=clone:stop_duration='+sec(hold)+',fps='+fps+',trim='+trim+',setpts=PTS-STARTPTS,'+fit+'[ovalph]')
        f.push('[ovcolor][ovalph]alphamerge,setpts=PTS-STARTPTS+'+sec(at)+'/TB[ov]')
      } else {
        f.push('['+i+':v]'+'fps='+fps+',trim='+trim+',setpts=PTS-STARTPTS+'+sec(at)+'/TB,'+fit+'[ov]')
      }
      const x=layout.motion?.length?motionExpression(layout,'x',width-b.w,at):b.x
      const y=layout.motion?.length?motionExpression(layout,'y',height-b.h,at):b.y
      f.push('['+v+'][ov]overlay=x='+x+':y='+y+':eof_action=pass:repeatlast=0:enable=between(t\\,'+sec(at)+'\\,'+sec(at+length)+')[mixedv]')
      v='mixedv'
      }
      if(input.audio){
        f.push('['+a+']volume='+layout.mainVolume+'[mixa]','['+i+':a]aresample=48000,aformat=channel_layouts=stereo,atrim='+trim+',asetpts=PTS-STARTPTS,'+(layout.overlayDenoise?'afftdn=nr=14:nf=-28,':'')+'adelay='+Math.round(at*1000)+':all=1,volume='+(layout.overlayVolume??1)+'[ova]','[mixa][ova]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95:level=0[mixeda]')
        a='mixeda'
      }else{
        f.push('['+a+']volume='+layout.mainVolume+'[mixeda]');a='mixeda'
      }
    }
    if(music){
      const mi=nextInput()
      const input=await writeMedia({blob:music.blob,duration:music.duration,width:0,height:0},mi)
      if(!input.audio)throw new Error('Could not read audio from the music track.')
      const at=Math.max(0,Math.min(music.start,d-1/fps))
      const stop=Math.min(music.to,music.from+d-at)
      args.push('-i',input.file)
      f.push('['+mi+':a]aresample=48000,aformat=channel_layouts=stereo,atrim=start='+sec(music.from)+':end='+sec(stop)+',asetpts=PTS-STARTPTS,adelay='+Math.round(at*1000)+':all=1,volume='+music.volume+'[music]')
      f.push('['+a+'][music]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95:level=0[aout]')
      a='aout'
    }
    const additions=extracted.filter(v=>v.start<d&&v.to>v.from).slice(0,5)
    if(additions.length){
      const tracks:string[]=[]
      for(const [j,e] of additions.entries()){
        const index=nextInput()
        const file=own('extracted-'+j+'.wav')
        await ff.writeFile(file,await fetchFile(e.blob));args.push('-i',file)
        const tag='ex'+j
        f.push('['+index+':a]aresample=48000,aformat=channel_layouts=stereo,atrim=start='+sec(e.from)+':end='+sec(Math.min(e.to,e.from+d-e.start))+',asetpts=PTS-STARTPTS,adelay='+Math.round(e.start*1000)+':all=1,volume='+e.volume+'['+tag+']')
        tracks.push('['+tag+']')
      }
      f.push('['+a+']'+tracks.join('')+'amix=inputs='+(1+tracks.length)+':duration=first:normalize=0,alimiter=limit=0.95:level=0[amixout]')
      a='amixout'
    }
    if(audioOnly){
      const out=own('caption.f32')
      status('Mixing caption audio…')
      await run([...args,'-filter_complex',f.join(';'),'-map','['+a+']','-vn','-t',sec(d),'-ac','1','-ar','16000','-c:a','pcm_f32le','-f','f32le',out],
        'Could not prepare Reel audio for captions.',d,'preparing',56,97)
      const bytes=await ff.readFile(out)
      if(typeof bytes==='string'||!bytes.byteLength||bytes.byteLength%4)throw new Error('No usable caption audio was created.')
      const copy=new Uint8Array(bytes.byteLength)
      copy.set(bytes)
      return new Float32Array(copy.buffer)
    }
    const text = titles.filter(t=>t.text.trim() && t.start<d && t.end>t.start).slice(0,8)
    const captionText=prepareCaptionOverlays(captions,d)
    if(text.length||captionText.length){
      const font=own('font.ttf')
      if(text.length)await ff.writeFile(font,await fetchFile(new URL('fonts/PitchCut-Title-800.ttf',document.baseURI).toString()))
      const filters=[]
      for(const [i,t] of text.entries()){
        const file=own('title-'+i+'.txt')
        await ff.writeFile(file,new TextEncoder().encode(t.text.trim().slice(0,100)))
        const style=reelTextStyle(t)
        const filter=captionOverlayFilter(font,file,t.start,Math.min(t.end,d))
        const styled=filter.replace('y=h*0.78','y=h*'+style.y.toFixed(5))
          .replace('x=(w-text_w)/2','x=w*'+style.x.toFixed(5)+'-text_w/2')
          .replace('fontsize=h/22','fontsize=h*'+style.size.toFixed(6))
          .replace('fontcolor=white','fontcolor=0x'+style.color.slice(1))
          .replace('bordercolor=black','bordercolor=0x'+style.edgeColor.slice(1))
        const em=height*style.size
        const border=Math.max(1,Math.round(em*.055))
        const boxPad=Math.max(2,Math.round(em*.15))
        filters.push(style.look==='box'?styled.replace('borderw=2','borderw=0:box=1:boxcolor=0x'+style.edgeColor.slice(1)+':boxborderw='+boxPad):style.look==='plain'?styled.replace('borderw=2','borderw=0'):styled.replace('borderw=2','borderw='+border))
      }
      if(captionText.length){
        captionFontsDir=key+'-caption-fonts'
        await ff.createDir(captionFontsDir)
        const captionFont=captionFontsDir+'/Manrope-Variable.ttf'
        files.add(captionFont)
        await ff.writeFile(captionFont,await fetchFile(new URL('fonts/Manrope-Variable.ttf',document.baseURI).toString()))
        const subs=own('captions.ass')
        await ff.writeFile(subs,new TextEncoder().encode(reelCaptionAss(captions,d,width/height,captionLook)))
        filters.push('ass='+subs+':fontsdir='+captionFontsDir)
      }
      f.push('['+v+']'+filters.join(',')+'[titled]'); v='titled'
    }
    status('Rendering your Reel')
    const out=own('output.mp4')
    await run([...args,'-filter_complex',f.join(';'),'-map','['+v+']','-map','['+a+']','-t',sec(d),'-c:v','libx264','-preset','ultrafast','-crf','18','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart',out],'Could not render the Reel.',d,'rendering',directMain?prepStart+3:58,97)
    report('finishing',99)
    const bytes=await ff.readFile(out)
    if(typeof bytes==='string'||bytes.byteLength<1000)throw new Error('No usable MP4 was created.')
    return new Blob([bytes as Uint8Array<ArrayBuffer>],{type:'video/mp4'})
  }finally{
    ff.off('log',log)
    signal?.removeEventListener('abort',cancel)
    if(!signal?.aborted){
      for(const path of files)await ff.deleteFile(path).catch(()=>undefined)
      if(captionFontsDir)await ff.deleteDir(captionFontsDir).catch(()=>undefined)
    }
  }
}


export async function renderReel(main:ReelMedia[],overlay:ReelMedia|null,mask:ReelMask|null,format:ReelFormat,fades:ReelFadePlan,layout:ReelLayout,status:(s:string)=>void,music:ReelMusic|null=null,titles:ReelText[]=[],extracted:DetachedAudio[]=[],preset:ReelExportPreset='1080-30',progress?:(event:ReelRenderProgress)=>void,signal?:AbortSignal,captions:ReadonlyArray<Caption>=[],captionLook?:ReelCaptionLook){
  const output=await runReel(main,overlay,mask,format,fades,layout,status,music,titles,extracted,preset,progress,signal,captions,false,captionLook)
  if(!(output instanceof Blob))throw new Error('No usable MP4 was created.')
  return output
}
export async function mixReelCaptionAudio(main:ReelMedia[],overlay:ReelMedia|null,format:ReelFormat,fades:ReelFadePlan,layout:ReelLayout,status:(s:string)=>void,music:ReelMusic|null,titles:ReelText[],extracted:DetachedAudio[],preset:ReelExportPreset,signal?:AbortSignal){
  const output=await runReel(main,overlay,null,format,fades,layout,status,music,titles,extracted,preset,undefined,signal,[],true)
  if(!(output instanceof Float32Array))throw new Error('No usable caption audio was created.')
  return output
}
