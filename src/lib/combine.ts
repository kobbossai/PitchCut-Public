
import { fetchFile } from '@ffmpeg/util'
import { getExportEngine, stopVideoEngine, trackVideoOutput, ffmpegProgressFlags, safePlaybackSpeed } from './video'
import { silenceRanges } from './export-rules'
import type { StoredClip } from './storage'

const fps=30, sec=(n:number)=>n.toFixed(5)
type Range=[number,number]
function keepSpans(duration:number,cuts:Range[]):Range[] {
  const spans:Range[]=[]
  let cursor=0
  for(const [start,end] of [...cuts].sort((a,b)=>a[0]-b[0])){
    if(start-cursor>=0.06)spans.push([cursor,start])
    cursor=Math.max(cursor,end)
  }
  if(duration-cursor>=0.06)spans.push([cursor,duration])
  return spans.length?spans:[[0,duration]]
}
export async function combineClips(clips:StoredClip[],fade:boolean,progress:(label:string,portion:number|undefined,eta?:number)=>void,signal?:AbortSignal){
  if(clips.length<2||clips.length>10)throw new Error('Select between two and ten clips.')
  const ffmpeg=await getExportEngine(signal)
  const abort=()=>stopVideoEngine(ffmpeg)
  signal?.addEventListener('abort',abort,{once:true})
  const id='combine-'+crypto.randomUUID()
  const files=new Set<string>()
  const sources:{file:string;duration:number}[]=[]
  let removed=0
  let messages:string[]=[]
  const log=({message}:{message:string})=>{messages.push(message)}
  ffmpeg.on('log',log)
  try{
    for(let i=0;i<clips.length;i++){
      const clip=clips[i],duration=clip.duration
      if(!Number.isFinite(duration)||duration<0.1)throw new Error(clip.name+' is too short to combine.')
      const input=id+'-in-'+i+'-'+clip.name.replace(/[^a-z0-9._-]/gi,'-'),output=id+'-clean-'+i+'.mp4'
      files.add(input);files.add(output)
      progress('Tidying clip '+(i+1)+' of '+clips.length,undefined)
      await ffmpeg.writeFile(input,await fetchFile(clip.file))
      messages=[]
      const scan=await ffmpeg.exec(['-i',input,'-map','0:v:0','-map','0:a:0?','-c:v','copy','-af','silencedetect=noise='+clip.settings.threshold+'dB:d='+clip.settings.minimum,'-f','null','-'])
      if(scan)throw new Error('Could not read '+clip.name+'.')
      const evidence=messages.join('\n')
      const hasAudio=/Stream #0:\d+[^\n]*:\s*Audio:/m.test(evidence)
      const auto=keepSpans(duration,hasAudio?silenceRanges(evidence,duration,clip.settings):[])
      const edits:Range[]=clip.segments.filter(s=>s.enabled&&s.end-s.start>=0.06).map(s=>[s.start,s.end])
      if(!edits.length)throw new Error('Restore at least one section of '+clip.name+' before combining it.')
      const both=edits.flatMap(([a,b])=>auto.map(([c,d]):Range=>[Math.max(a,c),Math.min(b,d)]).filter(([c,d])=>d-c>=0.06))
      const spans=both.length?both:edits
      const speed=safePlaybackSpeed(clip.speed)
      removed+=Math.max(0,edits.reduce((s,[a,b])=>s+b-a,0)-spans.reduce((s,[a,b])=>s+b-a,0))
      const lengths=spans.map(([a,b])=>Math.max(2,Math.round((b-a)/speed*fps))/fps)
      const filters:string[]=[]
      spans.forEach(([a,b],j)=>{
        const len=sec(lengths[j]), trim='start='+sec(a)+':end='+sec(b)
        filters.push('[0:v:0]trim='+trim+',setpts=(PTS-STARTPTS)/'+speed+',scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30,format=yuv420p,tpad=stop_mode=clone:stop_duration=1,trim=duration='+len+',setpts=PTS-STARTPTS[v'+j+']')
        filters.push((hasAudio?'[0:a:0]atrim='+trim+',asetpts=PTS-STARTPTS,atempo='+speed+',aresample=48000,aformat=channel_layouts=stereo,apad':'anullsrc=r=48000:cl=stereo')+',atrim=duration='+len+',asetpts=PTS-STARTPTS[a'+j+']')
      })
      filters.push(spans.map((_,j)=>'[v'+j+'][a'+j+']').join('')+'concat=n='+spans.length+':v=1:a=1[v][a]')
      messages=[]
      if(await ffmpeg.exec(['-i',input,'-filter_complex',filters.join(';'),'-map','[v]','-map','[a]','-c:v','libx264','-preset','ultrafast','-crf','23','-c:a','aac','-b:a','128k',output]))throw new Error('Could not tidy '+clip.name+'.')
      await ffmpeg.deleteFile(input).catch(()=>undefined)
      files.delete(input)
      sources.push({file:output,duration:lengths.reduce((a,b)=>a+b,0)})
    }
    const renderLabel=fade?'Adding fades and exporting...':'Joining clips and exporting...'
    progress(renderLabel,0)
    const final=id+'-output.mp4',filters:string[]=[]
    files.add(final)
    sources.forEach(({duration},i)=>{
      const len=sec(duration)
      filters.push('['+i+':v:0]fps=30,format=yuv420p,settb=1/30,tpad=stop_mode=clone:stop_duration=1,trim=duration='+len+',setpts=PTS-STARTPTS[v'+i+']')
      filters.push('['+i+':a:0]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=duration='+len+',asetpts=PTS-STARTPTS[a'+i+']')
    })
    let outV='v0',outA='a0',total=sources[0].duration
    const transitions:{at:number;duration:number}[]=[]
    if(fade){
      for(let i=1;i<sources.length;i++){
        const frames=Math.min(6,Math.floor(sources[i-1].duration*fps/3),Math.floor(sources[i].duration*fps/3))
        if(frames<1)throw new Error('One clip is too short for a fade. Choose straight cuts or use a longer clip.')
        const overlap=frames/fps,offset=total-overlap,v='vf'+i,a='af'+i
        filters.push('['+outV+'][v'+i+']xfade=transition=fade:duration='+sec(overlap)+':offset='+sec(offset)+'['+v+']')
        filters.push('['+outA+'][a'+i+']acrossfade=d='+sec(overlap)+'['+a+']')
        transitions.push({at:offset,duration:overlap})
        outV=v;outA=a;total+=sources[i].duration-overlap
      }
    }else{
      filters.push(sources.map((_,i)=>'[v'+i+'][a'+i+']').join('')+'concat=n='+sources.length+':v=1:a=1[vfinal][afinal]')
      outV='vfinal';outA='afinal';total=sources.reduce((n,c)=>n+c.duration,0)
    }
    filters.push('['+outV+']format=yuv420p[readyv]')
    messages=[]
    const args=sources.flatMap(c=>['-i',c.file])
    const measure=trackVideoOutput(total,(portion,eta)=>progress(renderLabel,portion,eta))
    ffmpeg.on('log',measure)
    try{if(await ffmpeg.exec([...ffmpegProgressFlags,...args,'-filter_complex',filters.join(';'),'-map','[readyv]','-map','['+outA+']','-t',sec(total),'-c:v','libx264','-preset','ultrafast','-crf','23','-c:a','aac','-movflags','+faststart',final]))throw new Error('Could not finish the combined video.')}finally{ffmpeg.off('log',measure)}
    const data=await ffmpeg.readFile(final)
    if(typeof data==='string'||data.length<1000)throw new Error('The combined MP4 was not usable.')
    progress('Finishing your video...',.99)
    return {blob:new Blob([new Uint8Array(data).buffer],{type:'video/mp4'}),removed,total,transitions}
  }catch(error){
    const detail=messages.filter(m=>/not found|invalid|failed|error/i.test(m)).slice(-2).join(' ')
    throw new Error((error instanceof Error?error.message:'Combine failed.')+(detail?' '+detail:''))
  }finally{
    ffmpeg.off('log',log)
    signal?.removeEventListener('abort',abort)
    if(!signal?.aborted)for(const file of files)await ffmpeg.deleteFile(file).catch(()=>undefined)
  }
}
