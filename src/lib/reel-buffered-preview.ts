
export type PreviewTrack = { id:string; blob:Blob; start:number; end:number; from:number; rate:number; gain:number; sourceLength:number; fadeIn?:number; fadeOut?:number }
export type PreviewOutput='direct'|'speaker'
export const withinBufferedPreviewLimit=(track:PreviewTrack)=>track.sourceLength<=120&&track.blob.size<=96*1024*1024
export const withinExtendedPreviewBudget=(tracks:PreviewTrack[])=>tracks.length<=2&&tracks.length>0&&
  tracks.every(t=>t.sourceLength>0&&t.sourceLength<=240&&t.blob.size<=384*1024*1024)&&
  tracks.reduce((sum,t)=>sum+t.sourceLength,0)<=300
type Active = { source:AudioBufferSourceNode; gain:GainNode; envelope:GainNode; level:number }

export function createBufferedPreview(fallback:(track:PreviewTrack)=>Promise<Blob|null>,longAudio:(track:PreviewTrack)=>Promise<Blob|null>){
  let ctx:AudioContext|null=null
  let master:GainNode|null=null
  let decoded=new Map<Blob,AudioBuffer|null>()
  const warming=new Map<Blob,Promise<AudioBuffer|null>>()
  let playing=new Map<string,Active>()
  let anchor:{time:number;clock:number;key:string}|null=null
  let disposed=false
  let audioOutput:HTMLAudioElement|null=null
  let audioDestination:MediaStreamAudioDestinationNode|null=null
  let generation=0
  let lastOutput:PreviewOutput|null=null
  // WebAudio otherwise inherits iOS's ambient category, unlike a native
  // media element. That category can be inaudible with the silent switch.
  const session=(navigator as Navigator & {audioSession?:{type:string}}).audioSession
  let previousSessionType:string|null=null
  const usePlaybackSession=()=>{
    if(!session)return
    try{
      if(previousSessionType===null)previousSessionType=session.type
      session.type='playback'
    }catch{/* Older or restricted engines keep their existing media policy. */}
  }
  const pause=()=>{
    anchor=null
    for(const node of playing.values()){
      try{node.source.stop()}catch{/* source already stopped */}
      node.source.disconnect()
      node.gain.disconnect()
      node.envelope.disconnect()
    }
    playing.clear()
  }
  const resetOutput=()=>{
    generation++
    pause()
    if(audioOutput){audioOutput.pause();audioOutput.srcObject=null;audioOutput=null}
    if(audioDestination){audioDestination.stream.getTracks().forEach(track=>track.stop());audioDestination=null}
    master?.disconnect();master=null
    void ctx?.close().catch(()=>undefined);ctx=null
    lastOutput=null
  }
  const prime=(tracks:PreviewTrack[])=>{
    if(disposed||typeof OfflineAudioContext!=='function')return
    const warm=tracks.slice(0,2).filter(t=>t.sourceLength<=90&&t.blob.size<=32*1024*1024)
    const wanted=new Set(warm.map(t=>t.blob))
    for(const key of warming.keys())if(!wanted.has(key))warming.delete(key)
    for(const track of warm){
      const blob=track.blob
      if(decoded.has(blob)||warming.has(blob))continue
      const task=(async()=>{
        try{
          const context=new OfflineAudioContext(2,1,48000)
          return await context.decodeAudioData(await blob.arrayBuffer())
        }catch{return null}
      })()
      warming.set(blob,task)
    }
  }
  const prepare=async (tracks:PreviewTrack[],output:PreviewOutput='direct',extended=false)=>{
    if(extended&&!withinExtendedPreviewBudget(tracks))throw new Error('Extended preview audio limit reached.')
    if(disposed)throw new Error('Audio mixer closed.')
    const Audio=window.AudioContext??(window as Window&{webkitAudioContext?:typeof AudioContext}).webkitAudioContext
    if(!Audio)throw new Error('This browser cannot play the preview audio mix.')
    if(lastOutput&&lastOutput!==output)resetOutput()
    if(session&&output==='speaker'){
      // Reassert the media category after an iOS route interruption.
      try{session.type='auto'}catch{/* keep the supported category */}
    }
    usePlaybackSession()
    ctx??=new Audio()
    lastOutput=output
    const epoch=generation
    // Call synchronously from Play, before decoding or waiting for any file.
    const resumed=ctx.resume()
    const context=ctx
    if(!master){
      master=context.createGain()
      if(output==='speaker'){
        if(typeof context.createMediaStreamDestination!=='function')throw new Error('Try the regular preview sound output instead.')
        audioDestination=context.createMediaStreamDestination()
        audioOutput=document.createElement('audio')
        audioOutput.srcObject=audioDestination.stream
        audioOutput.muted=false
        master.connect(audioDestination)
      }else master.connect(context.destination)
    }
    // Native speaker playback must start in the same tap as AudioContext.resume().
    let timer:ReturnType<typeof setTimeout>|undefined
    try{
      const outputStarted=audioOutput?.play()
      await Promise.race([
        Promise.all([resumed,outputStarted]),
        new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('Preview sound didn’t start. Tap Play again or switch audio output.')),4000)})
      ])
    }finally{clearTimeout(timer)}
    if(disposed||epoch!==generation)throw new Error('Preview sound changed.')
    if(context.state!=='running')throw new Error('Tap Play to start the preview audio.')
    const want=new Set(tracks.map(track=>track.blob))
    for(const key of decoded.keys())if(!want.has(key))decoded.delete(key)
    // Sequential fallback: do not submit overlapping extraction jobs.
    for(const track of tracks){
      if(disposed)throw new Error('Audio mixer closed.')
      if(decoded.has(track.blob))continue
      const large=!withinBufferedPreviewLimit(track)
      if(large&&!extended)throw new Error('For live preview audio, use source clips under 2 minutes and 96 MB.')
      let sound=large?null:(await warming.get(track.blob)??null)
      warming.delete(track.blob)
      if(disposed||epoch!==generation)throw new Error('Preview sound changed.')
      if(!sound&&large){
        const audio=await longAudio(track)
        sound=audio?await context.decodeAudioData(await audio.arrayBuffer()):null
      }else if(!sound){
        try{sound=await context.decodeAudioData(await track.blob.arrayBuffer())}
        catch{
          const audio=await fallback(track)
          sound=audio?await context.decodeAudioData(await audio.arrayBuffer()):null
        }
      }
      if(disposed||epoch!==generation)throw new Error('Preview sound changed.')
      decoded.set(track.blob,sound)
    }
  }
  const sync=(time:number,tracks:PreviewTrack[])=>{
    if(!ctx||!master||ctx.state!=='running')return
    const now=ctx.currentTime
    const key=tracks.map(a=>[a.id,a.start,a.end,a.from,a.rate,a.fadeIn,a.fadeOut].join(':')).join(',')
    if(!anchor||anchor.key!==key||Math.abs(anchor.time+Math.max(0,now-anchor.clock)-time)>.42){
      pause()
      const begin=now+.026
      anchor={time,clock:begin,key}
      for(const track of tracks){
        if(track.end-time<.013)continue
        const buf=decoded.get(track.blob)
        if(!buf)continue
        const start=Math.max(time,track.start)
        const from=Math.max(0,track.from+(start-track.start)*track.rate)
        const duration=Math.min(buf.duration-from,(track.end-start)*track.rate)
        if(duration<.013)continue
        const source=ctx.createBufferSource(),gain=ctx.createGain(),envelope=ctx.createGain()
        source.buffer=buf;source.playbackRate.value=track.rate;gain.gain.value=track.gain
        source.connect(gain);gain.connect(envelope);envelope.connect(master)
        const beginAt=begin+start-time
        const inEnd=track.start+(track.fadeIn??0),outStart=track.end-(track.fadeOut??0)
        const initial=start<inEnd?(start-track.start)/(track.fadeIn||1):start>outStart?(track.end-start)/(track.fadeOut||1):1
        envelope.gain.setValueAtTime(Math.max(0,Math.min(1,initial)),beginAt)
        if(inEnd>start)envelope.gain.linearRampToValueAtTime(1,begin+inEnd-time)
        if(track.fadeOut&&track.end>start){
          if(outStart>start)envelope.gain.setValueAtTime(1,begin+outStart-time)
          envelope.gain.linearRampToValueAtTime(0,begin+track.end-time)
        }
        source.start(beginAt,from,duration)
        playing.set(track.id,{source,gain,envelope,level:track.gain})
      }
    }
    for(const spec of tracks){
      const node=playing.get(spec.id)
      if(node&&node.level!==spec.gain){
        node.gain.gain.setTargetAtTime(spec.gain,now,.012)
        node.level=spec.gain
      }
    }
  }
  return {prepare,prime,sync,pause,stopOutput(){pause();audioOutput?.pause()},resetOutput,dispose(){disposed=true;resetOutput();decoded.clear();warming.clear()
    if(session&&previousSessionType!==null){try{if(session.type==='playback')session.type=previousSessionType}catch{/* no session override available */}}
  }}
}
