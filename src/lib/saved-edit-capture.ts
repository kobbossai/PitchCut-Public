type Timed={id:string;start:number;end:number}
export function timingChanges(before:readonly Timed[],after:readonly Timed[]){
 return before.filter(old=>{
  const cur=after.find(x=>x.id===old.id)
  return !!cur&&Number.isFinite(cur.start)&&Number.isFinite(cur.end)&&cur.end>cur.start&&(old.start!==cur.start||old.end!==cur.end)
 }).map(x=>({id:x.id,start:x.start,end:x.end}))
}
export function savedTimingChange(originals:readonly Timed[],current:readonly Timed[],rendered:readonly {id:string}[]){
 return timingChanges(originals,current).some(x=>rendered.some(r=>r.id===x.id))
}
export function savedEdgeDecision<T>(marked:ReadonlySet<T>,undone:ReadonlySet<T>,rendered:readonly T[]):'keep'|'undo'|undefined{
 const kept=rendered.some(box=>marked.has(box)),reversed=[...undone].some(box=>marked.has(box)&&!rendered.includes(box))
 return kept===reversed?undefined:kept?'keep':'undo'
}
