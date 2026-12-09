import { getEngine } from './video'

export const PHOTO_DEFAULT_SECONDS=3
const PHOTO_SOURCE_SECONDS=10
const PHOTO_EDGE=1920

const readPhoto=(file:File)=>new Promise<HTMLImageElement>((resolve,reject)=>{
  const image=new Image()
  const url=URL.createObjectURL(file)
  const finish=(ok:boolean)=>{
    clearTimeout(timer)
    image.onload=null;image.onerror=null
    if(ok&&image.naturalWidth&&image.naturalHeight)resolve(image)
    else {URL.revokeObjectURL(url);reject(new Error('Could not open '+file.name+'. Try a JPG, PNG or another photo that opens on this device.'))}
  }
  const timer=window.setTimeout(()=>finish(false),20000)
  image.onload=()=>finish(true)
  image.onerror=()=>finish(false)
  image.src=url
})

/** Make a real local, silent clip so previews/trim/archives use the video path. */
export async function photoAsReelClip(file:File):Promise<File>{
  const image=await readPhoto(file)
  const canvas=document.createElement('canvas')
  const scale=Math.min(1,PHOTO_EDGE/Math.max(image.naturalWidth,image.naturalHeight))
  try{
    canvas.width=Math.max(2,2*Math.round(image.naturalWidth*scale/2))
    canvas.height=Math.max(2,2*Math.round(image.naturalHeight*scale/2))
    const ctx=canvas.getContext('2d',{alpha:false})
    if(!ctx)throw new Error('Could not prepare this photo on your device.')
    ctx.imageSmoothingQuality='high'
    ctx.drawImage(image,0,0,canvas.width,canvas.height)
  }finally{URL.revokeObjectURL(image.src)}
  const pixels=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>{
    if(blob)resolve(blob)
    else reject(new Error('Could not prepare this photo on your device.'))
  },'image/png')).finally(()=>{canvas.width=1;canvas.height=1})
  const ff=await getEngine(), id='reel-photo-'+crypto.randomUUID(), input=id+'.png', output=id+'.mp4'
  try{
    await ff.writeFile(input,new Uint8Array(await pixels.arrayBuffer()))
    // Six samples per second preserve a still exactly in time and keep the
    // editable clip small; normal Reel export still renders at 30 fps.
    if(await ff.exec(['-framerate','6','-i',input,'-vf','loop=loop=60:size=1:start=0,setpts=N/6/TB,setsar=1','-t',String(PHOTO_SOURCE_SECONDS),'-an','-c:v','libx264','-preset','ultrafast','-crf','12','-pix_fmt','yuv420p','-movflags','+faststart',output]))throw new Error('Could not make a clip from this photo.')
    const bytes=await ff.readFile(output)
    if(typeof bytes==='string'||bytes.byteLength<1000)throw new Error('Could not make a clip from this photo.')
    return new File([new Uint8Array(bytes).buffer],file.name,{type:'video/mp4'})
  }finally{
    await ff.deleteFile(input).catch(()=>undefined)
    await ff.deleteFile(output).catch(()=>undefined)
  }
}
