export const transitionChoices=[
  {kind:'none',name:'None',description:'Cut straight to the next clip'},
  {kind:'fade',name:'Crossfade',description:'Blend the two clips'},
  {kind:'slowfade',name:'Slow Fade',description:'Blend into the next clip more slowly'},
  {kind:'fadeblack',name:'Fade through black',description:'Fade out and back through black'},
  {kind:'fadewhite',name:'Fade through white',description:'Fade out and back through white'},
  {kind:'wipeleft',name:'Left Wipe',description:'Reveal the next clip from right to left'},
] as const
export type ReelTransition=typeof transitionChoices[number]['kind']
export type SavedTransition=ReelTransition|boolean
export type ReelFadePlan=boolean|readonly SavedTransition[]
export const normalizeTransition=(value:unknown):ReelTransition=>
  value===true?'fade':value==='fade'||value==='slowfade'||value==='fadeblack'||value==='fadewhite'||value==='wipeleft'?value:'none'
export const transitionAt=(plan:ReelFadePlan,join:number)=>normalizeTransition(typeof plan==='boolean'?plan:plan[join])
export const overlap30=(kind:ReelTransition,before:number,after:number)=>
  kind==='none'?0:Math.min(kind==='fade'?6:kind==='slowfade'?24:kind==='wipeleft'?15:12,Math.floor(before*10),Math.floor(after*10))

export const exportTransition=(kind:ReelTransition)=>kind==='slowfade'?'fade':kind
