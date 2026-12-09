import VideoTransfer from './VideoTransfer'
import { useState } from 'react'
import { Download, ImageDown } from 'lucide-react'

export const isApplePhotosDevice=()=>/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.maxTouchPoints>1&&/Mac/.test(navigator.platform))
export default function SaveToPhotos({blob,name,disabled=false,compact=false}:{blob:Blob;name:string;disabled?:boolean;compact?:boolean}){
 const [notice,setNotice]=useState('')
 const [sharing,setSharing]=useState(false)
 if(!isApplePhotosDevice())return null
 if(typeof navigator.share!=='function'||typeof navigator.canShare!=='function'){
  return compact?<p className="pc-finished-save-note" role="status">Open PitchCut in Safari to save to Photos.</p>:null
 }

 const unavailable=()=>setNotice(compact?'Could not open Save Video here. Try opening PitchCut in Safari.':'Could not open Save Video here. Download MP4 is still available.')
 const share=()=>{
  setNotice('')
  try{
   const file=new File([blob],/\.mp4$/i.test(name)?name:name+'.mp4',{type:'video/mp4'})
   const payload={files:[file]}
   if(!navigator.canShare(payload)){unavailable();return}
   // Invoke synchronously inside the tap: an async export does not retain iOS user activation.
   setSharing(true)
   void navigator.share(payload).catch((error:unknown)=>{
    if(!(error instanceof Error)||error.name!=='AbortError')unavailable()
   }).finally(()=>setSharing(false))
  }catch{setSharing(false);unavailable()}
 }
 return <>
  {sharing&&<VideoTransfer label="Choose Save Video in the iPhone share menu"/>}
  <button className="button primary" type="button" disabled={disabled||sharing} onClick={share}>{compact?<ImageDown size={17} aria-hidden="true"/>:<Download size={17} aria-hidden="true"/>}{compact?'Save video':'Save to Photos'}</button>
  {(!compact||notice)&&<small className={compact?'pc-finished-save-note':'reel-preview-note'} role="status">{notice||'Choose Save Video in the iPhone share menu.'}</small>}
 </>
}
