import {openDB} from 'idb'
import type {ReelDraftData} from './reel-draft'

export type ReelArchiveSummary={id:string;name:string;createdAt:number;clips:number;exported:boolean}
let connection:ReturnType<typeof openDB>|undefined
function db(){
 return connection??=openDB('pitchcut-reel-archive',1,{upgrade(d){d.createObjectStore('project');d.createObjectStore('summary',{keyPath:'id'})}})
 .catch(e=>{connection=undefined;throw e})
}

export async function archiveReel(draft:ReelDraftData,name:string,exported:boolean){
 const id=crypto.randomUUID()
 const summary:ReelArchiveSummary={id,name,exported,createdAt:Date.now(),clips:draft.main.length+(draft.overlay?1:0)}
 const c=await db()
 const tx=c.transaction(['project','summary'],'readwrite')
 await Promise.all([tx.objectStore('project').put(draft,id),tx.objectStore('summary').put(summary),tx.done])
 return summary
}
export async function listReelArchives():Promise<ReelArchiveSummary[]>{
 return ((await (await db()).getAll('summary')) as ReelArchiveSummary[]).sort((a,b)=>b.createdAt-a.createdAt)
}
export async function readReelArchive(id:string):Promise<ReelDraftData>{
 const draft=await (await db()).get('project',id) as ReelDraftData|undefined
 if(!draft)throw new Error('This saved project could not be found.')
 return draft
}

export async function deleteReelArchive(id:string){
 const c=await db()
 const tx=c.transaction(['project','summary'],'readwrite')
 await Promise.all([tx.objectStore('project').delete(id),tx.objectStore('summary').delete(id),tx.done])
}
