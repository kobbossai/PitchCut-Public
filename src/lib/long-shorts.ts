import type { SpeechWord } from './analysis'
export type Moment = {start:number;end:number;label:string;excerpt:string;score:number}
export type Motion = {at:number;strength:number}
const hook=/^(?:here(?:'s| is)|what|why|how|if you|you know|the thing|the problem|so i|i thought|i never|i was|look|listen|wait)\b/i
const payoff=/\b(?:turns out|in the end|that(?:'s| is) why|the result|the best part|so now|finally|instead|you can|it worked|the point)\b/i
const dependent=/^(?:and then|but then|because|which|as i said|after that|like i said|that's why|it was|they were|he was|she was)\b/i
const sentence=(s:string)=>/[.!?]["')]*$/.test(s)
export function suggestShorts(words:SpeechWord[],motion:Motion[],duration:number,limit=5):Moment[]{
 const valid=words.filter(w=>w.text?.trim()&&Number.isFinite(w.start)&&Number.isFinite(w.end)&&w.start>=0&&w.end>w.start&&w.start<duration).sort((a,b)=>a.start-b.start)
 const phrases:SpeechWord[][]=[]
 let phrase:SpeechWord[]=[]
 for(const w of valid){
  if(phrase.length&&(w.start-phrase.at(-1)!.end>=.85||sentence(phrase.at(-1)!.text))){phrases.push(phrase);phrase=[]}
  phrase.push(w)
 }
 if(phrase.length)phrases.push(phrase)
 const picks:Moment[]=[]
 for(let i=0;i<phrases.length;i++){
  const startWord=phrases[i][0],opening=phrases[i].map(w=>w.text).join(' ')
  if(dependent.test(opening))continue
  const start=Math.max(0,startWord.start-.24)
  for(let j=i;j<Math.min(i+40,phrases.length);j++){
   const final=phrases[j].at(-1)!
   if(j>i&&phrases[j][0].start-phrases[j-1].at(-1)!.end>=3)break
   const end=Math.min(duration,final.end+.24), length=end-start
   if(length>60)break
   if(length<Math.min(duration*.85,12)||length<4)continue
   if(j===phrases.length-1&&!sentence(final.text)&&duration-final.end<.6)continue
   const text=phrases.slice(i,j+1).flat().map(w=>w.text).join(' ')
   if(text.split(/\s+/).length<12)continue
   const visual=motion.some(m=>m.at>=start-1.2&&m.at<=start+2&&m.strength>.11)
   const hasHook=hook.test(opening), hasPayoff=payoff.test(text)
   const score=(hasHook?2.6:0)+(hasPayoff?2.1:0)+(visual?1.25:0)+(sentence(final.text)?1:0)+Math.max(0,1.8-Math.abs(length-28)/14)
   picks.push({start,end,label:visual?'Spoken moment with a visual opening':hasHook&&hasPayoff?'Spoken hook and payoff':'Spoken highlight',excerpt:text,score})
  }
 }
 for(const m of motion){
  if(m.strength<.18||valid.some(w=>w.start>=m.at-3&&w.start<=m.at+10))continue
  const start=Math.max(0,m.at-2),end=Math.min(duration,m.at+16)
  if(end-start<7)continue
  picks.push({start,end,label:'Visual change · review for context',excerpt:'',score:Math.min(2.75,1+6*m.strength)})
 }
 const unique:Moment[]=[]
 for(const m of picks.sort((a,b)=>b.score-a.score||a.start-b.start)){
  if(unique.some(p=>Math.min(p.end,m.end)-Math.max(p.start,m.start)>0))continue
  unique.push(m)
  if(unique.length>=limit)break
 }
 return unique
}

export async function sampleMotion(video:HTMLVideoElement,duration:number,signal:AbortSignal,onProgress:(n:number)=>void):Promise<Motion[]>{
 const canvas=document.createElement('canvas');canvas.width=24;canvas.height=14
 const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)return []
 const step=Math.max(1.5,duration/80), marks:Motion[]=[]
 let previous:Uint8ClampedArray|undefined
 for(let t=.15;t<duration-.1;t+=step){
  signal.throwIfAborted()
  const ok=await new Promise<boolean>(resolve=>{
   let timer=0
   const done=(success:boolean)=>{clearTimeout(timer);video.removeEventListener('seeked',ready);signal.removeEventListener('abort',cancel);resolve(success)}
   const ready=()=>done(true), cancel=()=>done(false)
   video.addEventListener('seeked',ready,{once:true});signal.addEventListener('abort',cancel,{once:true})
   timer=window.setTimeout(cancel,1800)
   try{if(Math.abs(video.currentTime-t)<.05&&video.readyState>=2)ready();else video.currentTime=t}catch{cancel()}
  })
  signal.throwIfAborted()
  if(!ok)break
  ctx.drawImage(video,0,0,24,14)
  const data=ctx.getImageData(0,0,24,14).data
  if(previous){
   let sum=0
   for(let i=0;i<data.length;i+=4)sum+=Math.abs(data[i]-previous[i])+Math.abs(data[i+1]-previous[i+1])+Math.abs(data[i+2]-previous[i+2])
   marks.push({at:t,strength:sum/(24*14*3*255)})
  }
  previous=data;onProgress(t/duration)
 }
 return marks
}
