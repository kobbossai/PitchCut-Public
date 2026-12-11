import {useEffect,useRef,useState} from 'react'
import SaveToPhotos from './SaveToPhotos'
import './InstagramDownloader.css'

const endpoint='/api/instagram-reel'
const LIMIT=160*1024*1024
export default function InstagramDownloader({disabled,onImport}:{disabled:boolean,onImport:(file:File)=>Promise<boolean>}){
 const [available,setAvailable]=useState(false),[link,setLink]=useState(''),[rights,setRights]=useState(false)
 const [note,setNote]=useState(''),[file,setFile]=useState<File|null>(null),[preview,setPreview]=useState('')
 const [busy,setBusy]=useState(false)
 const job=useRef<AbortController|null>(null)
 const local=location.protocol==='http:'&&location.hostname==='127.0.0.1'
 useEffect(()=>{
   if(!local)return
   const abort=new AbortController()
   void fetch(endpoint,{cache:'no-store',redirect:'error',signal:abort.signal})
      .then(async r=>r.ok&&r.headers.get('Content-Type')?.includes('application/json')?(await r.json()).available===true:false)
      .then(v=>{if(!abort.signal.aborted)setAvailable(v)}).catch(()=>{})
   return ()=>{abort.abort();job.current?.abort()}
 },[local])
 useEffect(()=>{
   if(!file){setPreview('');return}
   const u=URL.createObjectURL(file);setPreview(u)
   return ()=>URL.revokeObjectURL(u)
 },[file])
 async function download(){
   if(!available||!rights||disabled||job.current)return
   const abort=new AbortController();job.current=abort;setBusy(true);setNote('')
   const timeout=window.setTimeout(()=>abort.abort('timeout'),90000)
   try{
     let code=''
     try{
       const u=new URL(link.trim())
       const match=/^\/(?:reel|reels|p)\/([A-Za-z0-9_-]{5,40})\/?$/.exec(u.pathname)
       if(u.protocol!=='https:'||!['www.instagram.com','instagram.com'].includes(u.host)||u.username||u.password||!match)throw Error()
       code=match[1]
     }catch{throw Error('Paste a direct Instagram Reel link.')}
     const r=await fetch(endpoint,{method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',signal:abort.signal,
       headers:{'Content-Type':'application/json','X-PitchCut-Local-Import':'1'},
       body:JSON.stringify({url:'https://www.instagram.com/reel/'+code+'/',rights:true})})
     if(!r.ok){const m=(await r.json().catch(()=>null))?.error;throw Error(typeof m==='string'&&m.length<250?m:'Could not download this Reel.')}
     const size=Number(r.headers.get('Content-Length'))
     if(r.headers.get('Content-Type')?.split(';')[0]!=='video/mp4'||!Number.isSafeInteger(size)||size<16||size>LIMIT)throw Error('No MP4 was returned.')
     const blob=await r.blob()
     if(blob.size!==size)throw Error('The download was incomplete.')
     if(!abort.signal.aborted){setFile(new File([blob],'instagram-'+code+'.mp4',{type:'video/mp4'}));setNote('Downloaded. Watch or save the original copy below.')}
   }catch(e){if(!abort.signal.aborted)setNote(e instanceof Error?e.message:'The download failed.');else if(abort.signal.reason==='timeout')setNote('The download timed out.')}
   finally{window.clearTimeout(timeout);if(job.current===abort){job.current=null;setBusy(false)}}
 }
 return <section className="pc-build-card public-ig-import" aria-labelledby="public-ig-title">
   <h2 id="public-ig-title">Instagram Downloader</h2>
   <p>Download an available copy of your own Instagram Reel without re-encoding it.</p>
   {!available?<p>To enable downloads, run PitchCut with the optional local Instagram helper and your own authorised Meta connection. See the README.</p>:
   <form onSubmit={e=>{e.preventDefault();void download()}}>
     <label>Instagram Reel link <input type="url" value={link} onChange={e=>setLink(e.target.value)} maxLength={4096} disabled={busy} required /></label>
     <label><input type="checkbox" checked={rights} onChange={e=>setRights(e.target.checked)} disabled={busy} /> I own this Reel or have permission to use it.</label>
     <button className="button primary" type="submit" disabled={disabled||busy||!rights||!link.trim()}>{busy?'Downloading…':'Download'}</button>
   </form>}
   {note&&<p role="status">{note}</p>}
   {file&&preview&&<div>
     <video src={preview} controls playsInline preload="metadata" aria-label="Downloaded Instagram Reel" />
     <div className="public-ig-actions">
       <SaveToPhotos blob={file} name={file.name} />
       <a className="button primary" href={preview} download={file.name}>Save MP4</a>
       <button type="button" className="button secondary" disabled={disabled||busy} onClick={()=>void onImport(file)}>Open in editor</button>
       <button type="button" className="button secondary" disabled={busy} onClick={()=>{setFile(null);setLink('');setRights(false);setNote('Preview cleared. Saved copies stay as they are.')}}>Delete</button>
     </div>
   </div>}
 </section>
}
