import type {ReelMask} from './reel-edit'
export type CleanupBox={left:number;top:number;width:number;height:number}
export function cleanOverlayMask(mask:ReelMask,boxes:CleanupBox[]|undefined):ReelMask{
 const valid=(boxes??[]).slice(0,6).filter(r=>r&&[r.left,r.top,r.width,r.height].every(Number.isFinite)&&r.width>0&&r.height>0&&r.left>=0&&r.top>=0&&r.left<1&&r.top<1)
 if(!valid.length)return mask
 const {width,height}=mask, pixels=width*height
 const ranges=valid.map(r=>({x0:Math.round(r.left*width),x1:Math.min(width,Math.round((r.left+r.width)*width)),y0:Math.round(r.top*height),y1:Math.min(height,Math.round((r.top+r.height)*height))}))
 const bytes=mask.bytes.slice()
 for(let offset=0;offset<bytes.length;offset+=pixels){
  for(const r of ranges)for(let y=r.y0;y<r.y1;y++)bytes.fill(0,offset+y*width+r.x0,offset+y*width+r.x1)
 }
 return {...mask,bytes}
}
