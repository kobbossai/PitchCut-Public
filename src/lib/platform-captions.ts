export type CaptionPlatform='youtube'|'tiktok'|'x'
export const captionPlatforms=['youtube','tiktok','x'] as const
const hashPattern=/(^|\s)#[^\s#]+/gu
const tagsOf=(s:string)=>Array.from(s.matchAll(hashPattern),m=>m[0].trim())
const clean=(s:string)=>s.replace(/\r\n?/g,'\n').trim()
const formatX=(s:string)=>s.normalize('NFKD').replace(/\p{M}/gu,'')
 .replace(/[‘’‚‛]/g,"'").replace(/[“”„‟]/g,'"').replace(/[‐‑‒–—―]/g,'-').replace(/…/g,'...')
 .replace(/[ßẞ]/g,'ss').replace(/æ/gi,c=>c==='Æ'?'AE':'ae').replace(/œ/gi,c=>c==='Œ'?'OE':'oe')
 .replace(/[^ -~\t\n]/gu,' ').replace(/[ \t]+/g,' ').replace(/ +\n/g,'\n').trim()
function shortX(s:string){
 const ascii=formatX(s)
 if(ascii.length<=280)return ascii
 const tags=tagsOf(ascii)
 const copy=ascii.replace(hashPattern,'$1').replace(/[ \t]+/g,' ').trim()
 if(copy.length>280){
  const head=copy.slice(0,277)
  const lastSpace=Math.max(head.lastIndexOf(' '),head.lastIndexOf('\n'))
  return (lastSpace>0?head.slice(0,lastSpace):head).trimEnd()+'...'
 }
 return tags.reduce((out,tag)=>{
  const next=out+(out===copy?(copy?'\n\n':''):' ')+tag
  return next.length<=280?next:out
 },copy)
}
export function autoCaption(platform:CaptionPlatform,description:string){
 const text=clean(description)
 if(platform==='youtube')return text
 if(platform==='x')return shortX(text)
 if(tagsOf(text).length<=5)return text
 let seen=0
 return text.replace(hashPattern,(token,separator:string)=>++seen<=5?token:separator)
  .replace(/[ \t]+\n/g,'\n').replace(/[ \t]{2,}/g,' ').trim()
}
export function validateCaption(platform:CaptionPlatform,caption:string,original:string){
 const tags=tagsOf(caption)
 if(tags.some(t=>!/^#[^\s#]{1,100}$/u.test(t)))return 'Keep each hashtag to 100 characters or fewer.'
 if(platform==='x'){
  if(original.trim()&&!caption.trim())return 'Add an X caption in plain English, or switch X off.'
  if(caption.length>280||/[^\x20-\x7E\n\t]/u.test(caption))return 'Use 280 characters or fewer and plain text for X.'
 }else{
  if(caption.length>2200)return 'Keep this caption within 2,200 characters.'
  if(tags.length>(platform==='tiktok'?5:30))return platform==='tiktok'?'Keep up to five TikTok hashtags.':'Keep up to thirty YouTube hashtags.'
 }
 return ''
}
