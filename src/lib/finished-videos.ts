
import { openDB } from 'idb'

export const exportKinds = ['Studio', 'Combine', 'Auto Build', 'Clone', 'Reel Edit'] as const
export type ExportKind = typeof exportKinds[number]
export type FinishedVideo = { id:string; name:string; kind:ExportKind; blob:Blob; createdAt:number }
export type SaveFinished = (blob:Blob,name:string,kind:ExportKind)=>Promise<boolean>

let connection: ReturnType<typeof openDB> | undefined
function db(){
  return connection ??= openDB('pitchcut-finished-videos',1,{
    upgrade(database){database.createObjectStore('videos',{keyPath:'id'})},
  }).catch(error=>{connection=undefined;throw error})
}
export async function listFinishedVideos():Promise<FinishedVideo[]>{
  return ((await (await db()).getAll('videos')) as FinishedVideo[]).sort((a,b)=>b.createdAt-a.createdAt)
}
export async function saveFinishedVideo(video:FinishedVideo){
  await (await db()).put('videos',video)
}
export async function deleteFinishedVideo(id:string){
  await (await db()).delete('videos',id)
}
