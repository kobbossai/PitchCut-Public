export type ReelTreatment='outline'|'plain'|'box'
export type ReelTextStyle={x?:number;y?:number;size?:number;color?:string;look?:ReelTreatment;outlineColor?:string;boxColor?:string}
export type ReelCaptionLook={look?:ReelTreatment;color?:string;highlight?:string;x?:number;y?:number;size?:number;outlineColor?:string;boxColor?:string}
export const reelTreatments=[['outline','Bold outline'],['plain','Plain'],['box','Box']] as const
const treatment=(v:unknown):ReelTreatment=>v==='plain'||v==='box'?v:'outline'
const colour=(v:unknown,fallback:string)=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)?v.toLowerCase():fallback
export function reelCaptionLook(v?:ReelCaptionLook){
 return {look:treatment(v?.look),color:colour(v?.color,'#ffffff'),highlight:colour(v?.highlight,'#ffd700'),edgeColor:colour(v?.look==='box'?v?.boxColor:v?.outlineColor,'#000000'),
   x:clamp(v?.x,.10,.90,.5), y:clamp(v?.y,.15,.98,.822),
   size:clamp(v?.size,reelTextSizeMin,reelTextSizeMax,.044)}
}
const clamp=(value:number|undefined,low:number,high:number,fallback:number)=>typeof value==='number'&&Number.isFinite(value)?Math.min(high,Math.max(low,value)):fallback
export const reelTextSizeMin=.018
export const reelTextSizeMax=.10
export function reelTextStyle(t:ReelTextStyle&{position:'top'|'middle'|'bottom'}){
  return {
    x:clamp(t.x,.02,.98,.5),
    y:clamp(t.y,.01,.95,t.position==='top'?.12:t.position==='middle'?.48:.78),
    size:clamp(t.size,reelTextSizeMin,reelTextSizeMax,1/22),
    color:colour(t.color,'#ffffff'),look:treatment(t.look),edgeColor:colour(t.look==='box'?t.boxColor:t.outlineColor,'#000000'),
    custom:t.x!==undefined||t.y!==undefined||t.size!==undefined||t.color!==undefined,
  }
}
