import {useEffect,useRef,type CSSProperties,type RefObject} from 'react'
import type {ReelMask} from '../lib/reel-edit'

type Props={videoRef:RefObject<HTMLVideoElement|null>; mask:ReelMask; partial?:boolean; visible:boolean; playing:boolean; style:CSSProperties}
export default function OverlayCutoutPreview({videoRef,mask,partial,visible,playing,style}:Props){
  const output=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    const video=videoRef.current, canvas=output.current
    if(!video||!canvas||!visible)return
    const context=canvas.getContext('2d')
    const alpha=document.createElement('canvas')
    alpha.width=mask.width;alpha.height=mask.height
    const ctx=alpha.getContext('2d')
    if(!context||!ctx)return
    const rgba=ctx.createImageData(mask.width,mask.height)
    const pixels=mask.width*mask.height, count=Math.floor(mask.bytes.length/pixels)
    let lastFrame=-1, lastVideo=-1, raf=0, alive=true
    const showRaw=()=>{canvas.removeAttribute('data-mask-frame');lastVideo=-1}
    const paint=(force=false)=>{
      if(video.readyState<2||!video.videoWidth||!count||video.seeking){showRaw();return}
      const time=video.currentTime
      if(!force&&Math.abs(lastVideo-time)<.04)return
      const position=Math.max(0,Math.floor(time*mask.fps+1e-4))
      if(partial&&position>=count){showRaw();return}
      const frame=Math.min(count-1,position)
      if(frame!==lastFrame){
        const offset=frame*pixels
        for(let i=0;i<pixels;i++)rgba.data[i*4+3]=mask.bytes[offset+i]
        ctx.putImageData(rgba,0,0)
        lastFrame=frame
      }
      if(!canvas.width||!canvas.height||lastVideo===-1){
        const scale=Math.min(1,640/Math.max(video.videoWidth,video.videoHeight))
        canvas.width=Math.max(1,Math.round(video.videoWidth*scale))
        canvas.height=Math.max(1,Math.round(video.videoHeight*scale))
      }
      context.globalCompositeOperation='source-over'
      context.clearRect(0,0,canvas.width,canvas.height)
      context.drawImage(video,0,0,canvas.width,canvas.height)
      context.globalCompositeOperation='destination-in'
      context.drawImage(alpha,0,0,canvas.width,canvas.height)
      context.globalCompositeOperation='source-over'
      canvas.dataset.maskFrame=String(frame)
      lastVideo=time
    }
    const refresh=()=>paint(true)
    const events=['loadeddata','seeked','timeupdate','pause','playing'] as const
    for(const event of events)video.addEventListener(event,refresh)
    video.addEventListener('seeking',showRaw)
    const loop=()=>{if(!alive)return;if(!video.paused)paint();raf=requestAnimationFrame(loop)}
    refresh()
    if(playing)raf=requestAnimationFrame(loop)
    return ()=>{alive=false;cancelAnimationFrame(raf);for(const event of events)video.removeEventListener(event,refresh);video.removeEventListener('seeking',showRaw);showRaw();alpha.width=0;alpha.height=0}
  },[videoRef,mask,partial,visible,playing])
  return <canvas ref={output} className="reel-overlay-cutout" data-testid="overlay-cutout-preview" aria-label="Background removed overlay preview" style={style}/>
}
