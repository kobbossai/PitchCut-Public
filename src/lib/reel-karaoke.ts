import type {Caption} from './video'
import {reelCaptionLook,type ReelCaptionLook} from './reel-text-style'
const time=(s:number)=>{
  const n=Math.max(0,Math.round(s*100))
  return Math.floor(n/360000)+':'+String(Math.floor(n/6000)%60).padStart(2,'0')+':'+String(Math.floor(n/100)%60).padStart(2,'0')+'.'+String(n%100).padStart(2,'0')
}
const clean=(s:string)=>s.replaceAll(String.fromCharCode(92),'\uff3c').replaceAll('{','\uff5b').replaceAll('}','\uff5d').replace(/[\r\n]+/g,' ')
export function spokenCaptionWords(c:Caption){
  const words=c.text.trim().split(/\s+/).filter(Boolean)
  const starts=c.wordStarts
  if(!starts||starts.length!==words.length||starts.some((n,i)=>!Number.isFinite(n)||n<c.start-.02||n>=c.end||(i>0&&n<starts[i-1])))return null
  return words.map((word,i)=>({word,start:Math.max(c.start,starts[i])}))
}
export function reelCaptionAss(captions:ReadonlyArray<Caption>,duration:number,aspect:number,options?:ReelCaptionLook){
  const look=reelCaptionLook(options)
  const bgr=(s:string)=>(s.slice(5,7)+s.slice(3,5)+s.slice(1,3)).toUpperCase()
  const fill=bgr(look.color),highlight=bgr(look.highlight),edge=bgr(look.edgeColor)
  const safeAspect=Number.isFinite(aspect)?Math.max(.25,Math.min(4,aspect)):9/16
  const frameW=Math.round(safeAspect*1000)
  const margin=Math.round(Math.max(20,(Math.abs(look.x-.5)+.02)*frameW))
  const pos=look.x===.5&&look.y===.822?'':'{'+String.fromCharCode(92)+'pos('+Math.round(look.x*frameW)+','+Math.round(look.y*1000)+')}'
  const header=[
    '[Script Info]','ScriptType: v4.00+','PlayResX: '+Math.round(safeAspect*1000),'PlayResY: 1000','WrapStyle: 0','ScaledBorderAndShadow: yes','',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Reel,Manrope ExtraLight,'+Math.round(look.size*1000)+',&H00'+fill+',&H00'+fill+',&H00'+edge+',&H00'+edge+',-1,0,0,0,100,100,0,0,'+(look.look==='box'?'3,6':look.look==='plain'?'1,0':'1,4')+',0,2,'+margin+','+margin+',178,1','',
    '[Events]','Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'
  ]
  for(const c of captions){
    if(!Number.isFinite(c.start)||!Number.isFinite(c.end)||!c.text.trim())continue
    const start=Math.max(0,c.start),end=Math.min(duration,c.end)
    if(end-start<.015)continue
    const words=spokenCaptionWords(c)
    const a=Math.round(start*100),b=Math.round(end*100)
    const ticks=[...new Set([a,...(words?.map(w=>Math.round(w.start*100)).filter(t=>t>a&&t<b)??[]),b])]
    for(let i=0;i<ticks.length-1;i++){
      const from=ticks[i],to=ticks[i+1]
      const line=words?words.map(({word,start:s})=>('{\\1c&H'+(Math.round(s*100)<=from?highlight:fill)+'&}')+clean(word)).join(' '):clean(c.text)
      header.push('Dialogue: 0,'+time(from/100)+','+time(to/100)+',Reel,,0,0,0,,'+pos+line)
    }
  }
  return header.join('\n')+'\n'
}
