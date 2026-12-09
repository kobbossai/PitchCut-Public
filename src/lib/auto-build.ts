import type { VisualTake } from './auto-build-picture'


export type Beat='hook'|'early'|'demo'|'final'
export type Role=Beat|'outro'|'review'|'skip'
export type Layout='marty'|'end'|'start'|'no-cta'
export type TakeText={id:string; text:string; unavailable?:boolean; visual?:VisualTake; duration?:number}
export type TakeLabel=TakeText & {role:Role; reason:string; manual?:boolean}

export const layouts:Record<Layout,{name:string; beats:Beat[]}> = {
 marty:{name:'Hook â†’ first CTA â†’ main bit â†’ final CTA',beats:['hook','early','demo','final']},
 end:{name:'Hook â†’ main bit â†’ final CTA',beats:['hook','demo','final']},
 start:{name:'Hook â†’ first CTA â†’ main bit',beats:['hook','early','demo']},
 'no-cta':{name:'Hook â†’ main bit',beats:['hook','demo']},
}
export const beatNames:Record<Role,string> = {
 hook:'Hook',early:'First call to action',demo:'Main bit / demo',final:'Final call to action',outro:'Sign-off (optional)',review:'Decide where this goes',skip:'Leave this clip out',
}
export const isLayout=(x:unknown):x is Layout=>typeof x==='string'&&Object.hasOwn(layouts,x)
const hook=/\b(stop scrolling|ever wondered|have you ever|tired of|if you (?:struggle|hate|are tired|keep struggling)|do you (?:ever|struggle)|here.s why|what if|wait (?:until|till) you see|you need to see|i bet you didn.t know|look what i found|the biggest mistake|why does my|does this happen to you|if you(?:.re| are) (?:trying|looking|struggling) to|if you.re looking for|if you.ve been looking for|looking for a|want a better)\b/
const demo=/\b(let me show|here.s how|this is how|watch how|here.s what you get|i tested|i use (?:it|this|the)|it comes with|you (?:just |then )?(?:pour|turn|twist|fold|push|pull|slide|plug|clip|shake|fill)|the (?:handle|lid|bottle|screen|brush|blade|filter|cover|base) (?:is|fits|locks|opens|slides|goes|has)|it (?:takes|lasts|holds|fits|opens|locks|weighs|has|stays))\b/
const productCommand=/\b(?:tap|click|hit|press|check|use|open|follow|shop|find|grab|get|buy|order)\b[^.!?]{0,45}\b(?:basket|cart|link|shop|yours|one for yourself|shop now)\b|\b(?:grab|get|order|shop|buy) (?:yours|one) (?:now|today|here|below)\b/
const early=/\b(before (?:i|we) (?:show|start|get into|demonstrate)|before the demo|first (?:off|up|things first)|quick reminder|before (?:i|we) forget|quickly before|while (?:i|we) show)\b/
const ending=/\b(thanks for watching|if you want one|if you (?:want|need|fancy) (?:it|one|this)|if you.re ready|if this helped|before you go|to wrap up|grab yours now|grab yours today|that.s it|to get yours|as always)\b/

const intro=/^(?:this is|meet|here (?:is|are|we have|i have)|today (?:we have|i.ve got)|look at this|look at (?:the size of|how (?:big|small|thick|thin|quick))|check this out)\b/
const indirectCTA=/\b(?:i(?:.ve| have) (?:left|put|popped|linked)|it(?:.s| is)|you(?:.ll| will) find (?:it|the link)|links?)\b[^.!?]{0,45}\b(?:in (?:my|the) showcase|linked (?:below|here|down there)|link(?:.s| is)? (?:down|below)|(?:yellow|orange) basket|link in (?:my|the) bio|pinned comment)\b/
const details=/\b(?:\d+|one hundred|a hundred|fifty|thirty|two hundred)\s*(?:ml|mil(?:s)?|millilit(?:er|re)s?|l|lit(?:er|re)s?|g|kg|grams?|kilos?|hours?|watts?|inch(?:es)?|pack)\b|\b(?:top notes?|base notes?|middle notes?|smells? (?:like|of)|notes? of|long[- ]lasting|build quality|battery life|high quality|what i like about|the best (?:bit|part)|the reason i (?:use|like)|perfect for|good for|ideal for|it (?:helps|makes it|keeps|saves|doesn.t)|you (?:can use it|get both)|the difference is|(?:range of|selection of|loads of|lots of|so many|plenty of) (?:different )?flavou?rs|flavou?rs? to choose from|mix(?:es| is|ed)? (?:really |very |so )?well|(?:no|without) (?:lumps|clumps)|dissolves|with (?:ice )?cold water|i went for|i.ve gone for|mix(?:es| is|ed)? with (?:water|milk)|tastes (?:fantastic|great|amazing|like)|available in)\b/
const benefit=/\b(?:absolutely|honestly|genuinely|really|actually) (?:insane|amazing|brilliant|incredible|lovely|impressive|gorgeous|good|great|worth it)|\b(?:well worth|great value|works? (?:great|well|a treat)|love (?:this|how it))\b/
const ctaEnd=/\b(?:still in stock|before (?:it.s|they.re) (?:gone|sold out)|before (?:it|they) sells? out|while stocks? last|while (?:it.s|they.re) still (?:in stock|there|available))\b/
const shoppingPointer=/\b(?:yellow|orange|little) basket\b[^.!?]{0,135}\b(?:tap (?:it|that)|click (?:it|that)|grab (?:it|one)|get yours|buy it|still in stock)\b/
const connecting=/^(?:then\b|well then\b|in that case\b)/
const audienceLead=/^(?:and )?if (?:you(?:.re| are|.ve| have)?|anyone)\b/
const saleContext=/\b(?:discount|on (?:offer|sale)|deal|special price)\b/
const conditionalClose=/^(?:so|and|but|right now)?[ ,]*(?:if|when) you (?:can )?see\b[^.!?]{0,60}\b(?:basket|cart|link)\b/
const visualIntro=/^(?:look at (?:the size of|how)|check out (?:the size|this)|look at this)\b/
const goodbye=/\b(?:i.ll see you (?:then|later|soon|in the next)|see you (?:then|later|soon|in the next|next time)|thanks for watching|cheers for watching|catch you later|bye(?: for now)?)\b/
function textSignals(text:string){
 const normal=text.toLowerCase().replace(/[\u2018\u2019]/g,"'").replace(/\s+/g,' ').trim()
 const bare=text.trim().replace(/[.!]+$/,'')
 const title=bare.split(/\s+/)
 const opener=title.length>=2&&title.length<=7&&title.filter(w=>/^[A-Z][a-zA-Z0-9-]*$/.test(w)).length>=2&&title.every(w=>/^[A-Z][a-zA-Z0-9-]*$/.test(w)||/^(?:and|of|the|by|for|&|\d+)$/.test(w))&&!/^(Yes|No|Okay|Right|Hello|Bye|Wow|Yep|Well|Good|Thanks|Wait|Just|That|Take|You|We|I)\b/.test(bare)
 const fact=details.test(normal)
 return { hook:hook.test(normal),intro:intro.test(normal),visualIntro:visualIntro.test(normal),closePointer:conditionalClose.test(normal),deal:saleContext.test(normal),opener,fact,demo:demo.test(normal)||fact||benefit.test(normal),cta:productCommand.test(normal)||indirectCTA.test(normal)||shoppingPointer.test(normal),early:early.test(normal),final:ending.test(normal),urgency:ctaEnd.test(normal),goodbye:goodbye.test(normal) }
}

export function suggestOrder(takes:TakeText[],layout:Layout):TakeLabel[]{
 const beats=layouts[layout].beats
 const hasProductContext=takes.some(t=>!t.unavailable&&(textSignals(t.text).fact||textSignals(t.text).cta))
 const suggestions=takes.map((take):TakeLabel=>{
  const text=take.text.trim()
  const result=(role:Role,reason:string):TakeLabel=>({...take,role,reason})
  if(!text||take.unavailable)return result('review','No clear speech to classify. Put it where it fits, or leave it out.')
  const s=textSignals(text)
  if(connecting.test(text.toLowerCase())&&/\b(?:worth (?:a try|trying|a look)|this (?:is|might be|could be) for you|give this a try)\b/i.test(text)&&!s.cta)
   return result('review','This sounds like the second half of an opening line.')
  if((s.cta&&(s.hook||s.demo))||(s.hook&&s.demo))return result('review','This sounds like more than one section. Choose where to put the whole take.')
  if(s.cta){
   const supportsFirst=beats.includes('early'), supportsFinal=beats.includes('final')
   if(!supportsFirst&&!supportsFinal)return result('review','This sounds like a call to action, but this layout has no CTA slot.')
   if(supportsFirst&&!supportsFinal)return result('early','A call to action matches the first CTA slot.')
   if(supportsFinal&&!supportsFirst)return result('final','A call to action matches the final CTA slot.')
   if(s.early!==s.final)return s.early?result('early','Spoken cues place this CTA before the demo.'):result('final','Spoken cues sound like a sign-off or final CTA.')
   if(s.urgency&&!s.early&&!s.final)return result('final','A last-chance shopping prompt fits the final CTA.')
   return result('review','This sounds like a call to action, but it could go near the start or at the end.')
  }
  if(s.goodbye)return result('outro','A sign-off, not a shopping CTA. It goes last.')
  if(s.hook)return result('hook','An opening question or attention-grabber.')
  if(s.visualIntro)return result('hook','The opening draws your eye to the product.')
  if(s.demo)return result('demo',s.fact?'A concrete product detail.':'Sounds like an explanation, benefit or product demo.')
  if(s.deal)return result('demo','Explains the offer before asking the viewer to act.')
  if(s.intro||(s.opener&&hasProductContext))return result('hook','A quick product introduction fits the opening hook.')
  return result('review','Not enough clues to place this take confidently.')
 })
 // A short product fact followed by an actual shopping instruction can be
 // the first CTA, if another clip is a distinct conditional close.
 const mixedFact=suggestions.filter(t=>{
  const c=textSignals(t.text)
  return t.role==='review'&&c.cta&&c.fact&&!c.hook&&!c.intro&&!c.early
 })
 const closing=suggestions.filter(t=>{
  const c=textSignals(t.text)
  return c.cta&&c.closePointer&&!c.early&&!c.hook&&!c.demo
 })
 const mixed=mixedFact.length===1?mixedFact[0]:undefined
 const close=closing.length===1?closing[0]:undefined
 if(mixed&&close&&suggestions.some(t=>t.role==='hook')&&suggestions.some(t=>t.role==='demo')){
  if(layout==='marty'){
   mixed.role='early';mixed.reason='Starts with a product fact and ends with the first shopping prompt.'
   close.role='final';close.reason='A separate basket prompt closes the video.'
  }else if(layout==='end'){
   mixed.role='demo';mixed.reason='Keeps the product fact in the middle; this take also contains a shopping prompt.'
  }
 }
 const clearMiddle=suggestions.some(t=>t.role==='demo')
 const clearEnd=suggestions.some(t=>t.role==='final')
 const hookTakes=suggestions.filter(t=>t.role==='hook')
 // A name split over quick shots makes more than one phrase look like a hook.
 // Prefer a clear visual reveal in that case. Keep the next part as context.
 if(clearMiddle&&hookTakes.length>1&&hookTakes.every(t=>{
  const spoken=textSignals(t.text)
  return spoken.opener&&!spoken.hook
 })){
  const ranked=[...hookTakes].sort((a,b)=>(b.visual?.reveal??0)-(a.visual?.reveal??0))
  const top=ranked[0].visual?.reveal??0, second=ranked[1].visual?.reveal??0
  const short=[...hookTakes].sort((a,b)=>(a.duration??Infinity)-(b.duration??Infinity))
  const durationResult=hookTakes.length===2&&(ranked.some(t=>!t.visual)||top<.27)&&short[0].duration!==undefined&&short[1].duration!==undefined&&short[0].duration<=1.5&&short[1].duration<=2.4&&short[0].duration<=short[1].duration*.75
  const winner=top>=.27&&top-second>=.065?ranked[0]:durationResult?short[0]:undefined
  if(winner){
   winner.reason=winner===ranked[0]&&top>=.27?'The product name and strongest reveal suggest this opener.':'Suggested opener: this is the shorter of two product-name takes.'
   for(const rest of ranked.filter(t=>t!==winner)){rest.role='demo';rest.reason='A short product-name take that follows the reveal.'}
  }
 }
 // A single shopping instruction, after a clear opening and body, is usually
 // the close. Do not turn it into two CTAs or override an explicit early cue.
 if(layout==='marty'&&!clearEnd&&clearMiddle&&suggestions.filter(t=>t.role==='hook').length===1){
  const ctas=suggestions.filter(t=>!t.unavailable&&textSignals(t.text).cta)
  if(ctas.length===1&&ctas[0].role==='review'){
   const cta=ctas[0], cues=textSignals(cta.text)
   if(!cues.early&&!cues.hook&&!cues.demo){
    cta.role='final';cta.reason='The only shopping prompt in this set fits the close. No first CTA was found.'
   }
  }
 }
 // Visual cues are relative to the set, not filenames or import order.
 // Never infer what someone is asking viewers to do from motion alone.
 const visualOnly=(take:TakeLabel)=>take.role==='review'&&(!take.text.trim()||take.unavailable)&&take.visual
 const visualCandidates=suggestions.filter(visualOnly)
 const distinct=[...visualCandidates].sort((a,b)=>b.visual!.reveal-a.visual!.reveal)
 const spokenStory=suggestions.some(t=>t.role==='demo')&&suggestions.some(t=>t.role==='early'||t.role==='final'||t.role==='outro')
 const hookAlready=suggestions.some(t=>t.role==='hook')
 const strongest=distinct[0], nextStrongest=distinct[1]?.visual?.reveal??0
 if(!hookAlready&&spokenStory&&strongest&&strongest.visual!.reveal>=.48&&strongest.visual!.reveal-nextStrongest>=.16){
  strongest.role='hook';strongest.reason='Suggested visual hook: a strong subject reveal before the spoken clips. Check the preview.'
 }
 const hasHook=suggestions.some(t=>t.role==='hook')
 if(hasHook&&spokenStory)for(const t of visualCandidates)if(t.role==='review'&&t.visual!.detail>=.33&&t.visual!.reveal<.48){
  t.role='demo';t.reason='Suggested product footage for the middle. Check the preview.'
 }
 let hookContinuation:TakeLabel|undefined
 const openings=suggestions.filter(t=>t.role==='hook')
 if(openings.length===1&&audienceLead.test(openings[0].text.toLowerCase())){
  const replies=suggestions.filter(t=>t.role==='review'&&t.reason==='This sounds like the second half of an opening line.')
  if(replies.length===1){hookContinuation=replies[0];hookContinuation.role='hook';hookContinuation.reason='Continues the opening question or setup.'}
 }
 for(const role of ['hook','early','final'] as Beat[]){
  const duplicates=suggestions.filter(item=>item.role===role)
  if(duplicates.length>1&&!(role==='hook'&&duplicates.length===2&&hookContinuation))for(const take of duplicates){
   take.role='review';take.reason='More than one take matches '+beatNames[role]+'. Pick the take you want.'
  }
 }
 // Start the middle with concrete product information, then opinions.
 // Keep tied takes in import order and leave later manual moves alone.
 const bodyRank=(take:TakeLabel)=>take.reason.startsWith('A short product-name')?3:
   /\b(?:flavou?rs?|volume|colour|color|sizes?|millilit|mil bottle|gram|litre|pack)\b/i.test(take.text)?2:
   textSignals(take.text).fact?1:textSignals(take.text).deal?-1:0
 const middle=suggestions.filter(take=>take.role==='demo').sort((a,b)=>bodyRank(b)-bodyRank(a))
 let next=0
 return suggestions.filter(take=>take!==hookContinuation).map(take=>take.role==='demo'?middle[next++]:take).flatMap(take=>take.role==='hook'&&hookContinuation?[take,hookContinuation]:[take])
}

export const missingBeats=(takes:TakeLabel[],layout:Layout)=>layouts[layout].beats.filter(beat=>!takes.some(take=>take.role===beat))
export function inLayoutOrder(takes:TakeLabel[],layout:Layout) {
 const beats:Role[]=[...layouts[layout].beats,'outro']
 return takes.filter(take=>beats.includes(take.role)).sort((a,b)=>beats.indexOf(a.role)-beats.indexOf(b.role))
}


