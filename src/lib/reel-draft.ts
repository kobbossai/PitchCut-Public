import type {SavedTransition} from './reel-transitions'
import { openDB } from 'idb'
import type {Caption} from './video'
import type {ReelCaptionLook} from './reel-text-style'
import type { DetachedAudio, ReelClipEdit, ReelFormat, ReelLayout, ReelMusic, ReelText } from './reel-edit'

type ReelRef={id:string;sourceId:string;name:string;duration:number;width:number;height:number;edit?:ReelClipEdit}
type MusicRef=Omit<ReelMusic,'blob'>&{name:string;sourceId:string}
export type ReelDraftData={
  main:(ReelRef&{blob:Blob})[];overlay:(ReelRef&{blob:Blob})|null;music:(MusicRef&{blob:Blob})|null
  extracted?:DetachedAudio[]
  selected:string;format:ReelFormat;fade:boolean;joins?:Record<string,SavedTransition>;cutout:boolean;layout:ReelLayout; titles?:ReelText[]; captions?:Caption[];captionLook?:ReelCaptionLook
}
type Saved=Omit<ReelDraftData,'main'|'overlay'|'music'|'extracted'>&{main:ReelRef[];overlay:ReelRef|null;music:MusicRef|null;extracted?:Omit<DetachedAudio,'blob'>[]}
let connection:ReturnType<typeof openDB>|undefined
function db(){
  return connection??=openDB('pitchcut-reel-edit',1,{upgrade(d){d.createObjectStore('draft');d.createObjectStore('media')}})
    .catch(e=>{connection=undefined;throw e})
}
export async function loadReelDraft():Promise<ReelDraftData|null>{
  const c=await db()
  const tx=c.transaction(['draft','media'],'readonly')
  const data=await tx.objectStore('draft').get('active') as Saved|undefined
  if(!data){await tx.done;return null}
  const read=async<T extends {sourceId:string}>(meta:T):Promise<T&{blob:Blob}>=>{
    const blob=await tx.objectStore('media').get(meta.sourceId)
    if(!(blob instanceof Blob))throw new Error('One of the draft’s clips could not be restored.')
    return {...meta,blob}
  }
  const [main,overlay,music,extracted]=await Promise.all([
    Promise.all(data.main.map(read)),data.overlay?read(data.overlay):null,data.music?read(data.music):null,Promise.all((data.extracted??[]).map(read)),
  ])
  await tx.done
  return {...data,main,overlay,music,extracted}
}
export async function saveReelDraft(d:ReelDraftData){
  const c=await db()
  const tx=c.transaction(['draft','media'],'readwrite')
  const media=tx.objectStore('media'), used=new Map<string,Blob>()
  const withoutBlob=<T extends {sourceId:string;blob:Blob}>({blob,...entry}:T)=>{
    used.set(entry.sourceId,blob);return entry
  }
  const safe:Saved={...d,main:d.main.map(withoutBlob),overlay:d.overlay?withoutBlob(d.overlay):null,music:d.music?withoutBlob(d.music):null,extracted:d.extracted?.map(withoutBlob)}
  const old=await media.getAllKeys()
  const exists=new Set(old)
  await Promise.all([...used].filter(([id])=>!exists.has(id)).map(([id,blob])=>media.put(blob,id)))
  await Promise.all(old.filter(id=>!used.has(String(id))).map(id=>media.delete(id)))
  await tx.objectStore('draft').put(safe,'active')
  await tx.done
}
