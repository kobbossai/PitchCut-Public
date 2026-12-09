import {VideoDownload} from './VideoTransfer'
import { useEffect,useState } from 'react'
import { ImageDown, Film, Trash2 } from 'lucide-react'
import type { FinishedVideo } from '../lib/finished-videos'
import SaveToPhotos,{isApplePhotosDevice} from './SaveToPhotos'
import './LibraryMedia.css'

const cleanTitle=(name:string)=>name.replace(/\.mp4$/i,'')
function FinishedCard({video,onDelete}:{video:FinishedVideo;onDelete:(video:FinishedVideo)=>void}){
 const [url,setUrl]=useState('')
 const apple=isApplePhotosDevice()
 const title=cleanTitle(video.name)
 useEffect(()=>{
  const href=URL.createObjectURL(video.blob)
  setUrl(href)
  return ()=>URL.revokeObjectURL(href)
 },[video.blob])
 return <article className="library-card pc-finished-card" data-testid="finished-video">
   <div className="library-thumb">{url&&<video aria-label={'Play '+title} controls playsInline preload="metadata" src={url}/>}</div>
   <div className="library-info">
    <h3 title={title}>{title}</h3>
    <time dateTime={new Date(video.createdAt).toISOString()}>{new Date(video.createdAt).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'})}</time>
    <div className="pc-finished-actions">
      {apple?<SaveToPhotos key={url} blob={video.blob} name={video.name} compact/>:url&&<VideoDownload className="button primary" href={url} download={video.name}><ImageDown size={17} aria-hidden="true"/>Save video</VideoDownload>}
      <button type="button" className="button secondary pc-finished-delete" aria-label={'Remove finished video '+video.name} onClick={()=>onDelete(video)}><Trash2 size={16} aria-hidden="true"/>Delete</button>
    </div>
   </div>
 </article>
}
export default function FinishedMedia({videos,onDelete}:{videos:FinishedVideo[];onDelete:(video:FinishedVideo)=>void}){
 return videos.length?<div className="library-grid pc-finished-grid">{videos.map(video=><FinishedCard key={video.id} video={video} onDelete={onDelete}/>)}</div>:
 <div role="status" className="pc-library-empty"><Film size={23}/><h3>No finished videos yet</h3><p>Export a video and it will appear here.</p></div>
}
