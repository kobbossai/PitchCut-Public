type Opts<T>={
 visible:()=>boolean;canRead:()=>boolean;read:()=>Promise<T>;update:(value:T)=>void;keepPolling:(value:T)=>boolean
 claim:()=>boolean;release:()=>void
 now?:()=>number; schedule?:(run:()=>void,delay:number)=>unknown;unschedule?:(handle:unknown)=>void
}
export function startReceiptPolling<T>(o:Opts<T>){
 const now=o.now??Date.now, schedule=o.schedule??((cb,ms)=>setTimeout(cb,ms))
 const unschedule=o.unschedule??(h=>clearTimeout(h as ReturnType<typeof setTimeout>))
 const deadline=now()+180000
 let handle:unknown,stopped=false,reads=0
 const stop=()=>{stopped=true;if(handle!==undefined)unschedule(handle)}
 const arm=(delay:number)=>{if(!stopped&&reads<12&&now()+delay<=deadline)handle=schedule(()=>void tick(),delay)}
 async function tick(){
  if(stopped||now()>=deadline||reads>=12)return
  if(!o.visible()||!o.canRead()||!o.claim()){arm(4000);return}
  reads++
  try{
   const result=await o.read()
   if(stopped)return
   // An uncertain lookup is not evidence that an existing processing state ended.
   o.update(result)
   if(!o.keepPolling(result)){stop();return}
  }catch{}finally{o.release()}
  arm(Math.min(20000,4000+reads*1500))
 }
 arm(4000)
 return stop
}
