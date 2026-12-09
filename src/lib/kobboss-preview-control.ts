// Ephemeral owner-approved renderer channel. No credentials or editor data cross it.
export const KOBBOSS_PREVIEW_ORIGIN='http://127.0.0.1:47821'
const hex=/^[a-f0-9]{32}$/
const actions=['play-preview','pause-preview','rewind-preview'] as const
export type PreviewControlAction=typeof actions[number]
type Execute=(action:PreviewControlAction,isCurrent:()=>boolean)=>Promise<boolean>|boolean

export function listenToKobBossPreview(execute:Execute){
 if(window.parent===window)return ()=>{}
 const parent=window.parent
 let session='',expires=0,disposed=false,working=false
 const seen=new Set<string>()
 const usedSessions=new Set<string>()
 const clear=()=>{session='';expires=0;seen.clear()}
 const onMessage=(event:MessageEvent)=>{
  if(disposed||event.origin!==KOBBOSS_PREVIEW_ORIGIN||event.source!==parent)return
  const d=event.data
  if(!d||typeof d!=='object'||Array.isArray(d)||d.v!==1||typeof d.session!=='string'||!hex.test(d.session))return
  const count=Object.keys(d).length
  if(d.type==='kobboss-pitchcut-control-enable'&&count===3){
   if(usedSessions.has(d.session)||usedSessions.size>=64)return
   usedSessions.add(d.session)
   session=d.session;expires=performance.now()+600_000;seen.clear()
   return
  }
  if(!session||d.session!==session||performance.now()>=expires)return
  if(d.type==='kobboss-pitchcut-control-disable'&&count===3){clear();return}
  if(d.type!=='kobboss-pitchcut-control'||count!==5||typeof d.id!=='string'||!hex.test(d.id)||!actions.includes(d.action)||seen.has(d.id)||seen.size>=256)return
  const own=session,id=d.id
  seen.add(id)
  const current=()=>!disposed&&session===own&&performance.now()<expires
  const deliver=(ok:boolean)=>{if(current())parent.postMessage({type:'pitchcut-control-result',v:1,id,session:own,ok},KOBBOSS_PREVIEW_ORIGIN)}
  if(working){deliver(false);return}
  working=true
  void Promise.resolve().then(()=>current()?execute(d.action,current):false).then(ok=>deliver(ok===true),()=>deliver(false)).finally(()=>{working=false})
 }
 window.addEventListener('message',onMessage)
 return ()=>{disposed=true;clear();window.removeEventListener('message',onMessage)}
}

export function waitForPreview(predicate:()=>boolean,current:()=>boolean,maxMs:number){
 const started=performance.now()
 return new Promise<boolean>(resolve=>{
  const check=()=>{
   if(!current()){resolve(false);return}
   if(predicate()){resolve(true);return}
   if(performance.now()-started>=maxMs){resolve(false);return}
   setTimeout(check,35)
  }
  check()
 })
}

