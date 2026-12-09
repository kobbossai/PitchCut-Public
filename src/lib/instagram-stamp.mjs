// Prototype only: returns a review candidate, not permission to erase.
// All coordinates refer to the supplied decoded/downsampled frame.
const maxPixels=640*960;
export function detectInstagramStamp(rgba,w,h){
 const first=scanInstagramStamp(rgba,w,h,false)
 if(first.status!=='no-match')return first
 const colored=scanInstagramStamp(rgba,w,h,true)
 if(colored.status!=='no-match')return colored
 const slot=scanKnownSlots(rgba,w,h)
 return slot.status==='no-match'?scanTemplateSlots(rgba,w,h):slot
}
function scanInstagramStamp(rgba,w,h,allowColor,minWhite=195){
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<96||h<96||w>960||h>1280||w*h>maxPixels||!(rgba instanceof Uint8ClampedArray)||rgba.length!==w*h*4)return {status:'unsupported'};
 const white=new Uint8Array(w*h),ink=new Uint8Array(w*h),seen=new Uint8Array(w*h),list=[];
 for(let i=0;i<white.length;i++){
  const n=i*4,r=rgba[n],g=rgba[n+1],b=rgba[n+2];
  white[i]=Math.min(r,g,b)>=minWhite&&Math.max(r,g,b)-Math.min(r,g,b)<=32?1:0;
  const chroma=(r>=122&&r-g>=42&&(b>=60||g>=65)||b>=120&&b-g>=48&&r>=65)&&Math.max(r,g,b)-Math.min(r,g,b)>=48;
  ink[i]=allowColor?Number(chroma):white[i];
 }
 // Bounded components. Stop rather than processing pathological white noise.
 let total=0;
 for(let start=0;start<white.length;start++){
  if(!ink[start]||seen[start])continue;
  if(++total>12000)return {status:'ambiguous'};
  const q=[start];seen[start]=1;let x0=w,y0=h,x1=0,y1=0;
  for(let k=0;k<q.length;k++){
   const i=q[k],x=i%w,y=Math.floor(i/w);
   x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);
   for(let yy=Math.max(0,y-1);yy<=Math.min(h-1,y+1);yy++)for(let xx=Math.max(0,x-1);xx<=Math.min(w-1,x+1);xx++){
    const j=yy*w+xx;if(ink[j]&&!seen[j]){seen[j]=1;q.push(j);}
   }
  }
  const a=x1-x0+1,b=y1-y0+1;
  if(a<14||a>72||b<14||b>72||a/b<.85||a/b>1.18||q.length<a*b*.12||q.length>a*b*.60||x0<3||y0<3||x1>w-4||y1>h-4)continue;
  list.push({x:x0,y:y0,w:a,h:b});
 }
 const found=[];
 for(const c of list){
  const at=(x,y)=>ink[(c.y+Math.round(y*(c.h-1)))*w+c.x+Math.round(x*(c.w-1))];
  // Camera outline, inner lens ring and top-right dot. These must be visible.
  const positive=[[.25,0],[.5,0],[.75,0],[.25,1],[.5,1],[.75,1],[0,.25],[0,.5],[0,.75],[1,.25],[1,.5],[1,.75],[.5,.29],[.5,.71],[.29,.5],[.71,.5],[.76,.24]];
  const negative=[[.5,.5],[.19,.19],[.19,.81],[.81,.81],[.5,.17],[.17,.5]];
  const near=(x,y)=>{
   const px=c.x+Math.round(x*(c.w-1)),py=c.y+Math.round(y*(c.h-1)),r=Math.max(1,Math.round(c.w*.035));
   for(let yy=Math.max(0,py-r);yy<=Math.min(h-1,py+r);yy++)for(let xx=Math.max(0,px-r);xx<=Math.min(w-1,px+r);xx++)if(ink[yy*w+xx])return 1;
   return 0;
  };
  if(positive.reduce((n,[x,y])=>n+near(x,y),0)<16||negative.reduce((n,[x,y])=>n+at(x,y),0)>1)continue;
  // Handle below the glyph, no arbitrary global text or OCR capture.
  const left=Math.max(3,c.x-Math.floor(c.w*4)),right=Math.min(w-4,c.x+Math.floor(c.w*4.35));
  const top=Math.floor(c.y+c.h*1.25),bottom=Math.min(h-4,Math.floor(c.y+c.h*2.25));
  if(top>=bottom)continue;
  // Projection locates a narrow dense text band with many separated vertical strokes.
  let best=null;
  const bandHeight=Math.max(4,Math.round(c.h*.35));
  for(let y=top;y+bandHeight<=bottom;y++){
   let count=0,minX=w,maxX=-1,cols=0,runs=0,inRun=false;
   for(let x=left;x<=right;x++){
    let n=0;for(let yy=y;yy<y+bandHeight;yy++)n+=white[yy*w+x];
    count+=n;const on=n>=2;
    if(on){minX=Math.min(minX,x);maxX=Math.max(maxX,x);cols++;if(!inRun)runs++;}
    inRun=on;
   }
   const width=maxX-minX+1;
   if(width<c.w*1.6||width>c.w*5.2||runs<7||count/(width*bandHeight)<.12||count/(width*bandHeight)>.62||cols/width>.8)continue;
   if(!best||count>best.count)best={count,x:minX,y,width,height:bandHeight};
  }
  if(!best)continue;
  const x=Math.min(c.x,best.x)-2,y=c.y-2;
  const rightEdge=Math.max(c.x+c.w,best.x+best.width)+2,bottomEdge=best.y+best.height+2;
  if((rightEdge-x)*(bottomEdge-y)>w*h*.055)continue;
  found.push({x,y,width:rightEdge-x,height:bottomEdge-y,glyph:c,handle:{x:best.x,y:best.y,width:best.width,height:best.height},family:'instagram-white-stamp',confidence:'review-only'});
 }
 return found.length===1?{status:'candidate',region:found[0]}:{status:found.length?'ambiguous':'no-match'};
}
function scanKnownSlots(rgba,w,h){
 const hits=[];
 for(const [fx,fy] of [[.867,.255],[.081,.547]]){
  const startX=Math.max(0,Math.floor((fx-.18)*w)),startY=Math.max(0,Math.floor((fy-.035)*h));
  const stopX=Math.min(w,Math.ceil((fx+.24)*w)),stopY=Math.min(h,Math.ceil((fy+.09)*h));
  const xw=stopX-startX,yh=stopY-startY;
  if(xw<96||yh<96)continue;
  const cut=new Uint8ClampedArray(xw*yh*4);
  for(let row=0;row<yh;row++){
   const pos=((startY+row)*w+startX)*4;cut.set(rgba.subarray(pos,pos+xw*4),row*xw*4);
  }
  for(const t of [218,231,242,208,193]){
   const r=scanInstagramStamp(cut,xw,yh,false,t);
   if(r.status!=='candidate')continue;
   const {region:q}=r,{glyph:g,handle:h0}=q;
   if(Math.abs((g.x+startX)/w-fx)>.023||Math.abs((g.y+startY)/h-fy)>.02||g.w/w<.036||g.w/w>.077)continue;
   hits.push({...q,x:q.x+startX,y:q.y+startY,glyph:{...g,x:g.x+startX,y:g.y+startY},handle:{...h0,x:h0.x+startX,y:h0.y+startY}});
   break;
  }
 }
 return hits.length===1?{status:'candidate',region:hits[0]}:{status:hits.length?'ambiguous':'no-match'};
}
function scanTemplateSlots(rgba,w,h){
 // Known layouts are search hints only. Require the camera arcs, lens and handle
 // strokes at their relative spacing; never treat the box's position as a match.
 if(w<250||w>600||h/w<1.55||h/w>2.03)return {status:'no-match'};
 const hits=[];
 function level(x,y){const i=(y*w+x)*4;return (2*rgba[i]+5*rgba[i+1]+rgba[i+2])/8}
 function inkScore(x,y){
  const i=(y*w+x)*4,r=rgba[i],g=rgba[i+1],b=rgba[i+2];
  if(Math.min(r,g,b)>207&&Math.max(r,g,b)-Math.min(r,g,b)<43)return 2;
  if((r>=128&&r-g>=40&&(b>=67||g>=70)||b>=123&&b-g>=51&&r>=78)&&Math.max(r,g,b)-Math.min(r,g,b)>=55)return 1;
  return 0;
 }
 const pairs=[
  [.27,.06,.27,.19],[.49,.055,.49,.18],[.70,.06,.70,.18],
  [.27,.94,.27,.82],[.5,.94,.5,.82],[.73,.94,.73,.82],
  [.055,.29,.17,.29],[.055,.50,.17,.50],[.055,.71,.17,.71],
  [.945,.29,.82,.29],[.945,.51,.82,.51],[.945,.72,.82,.72],
  [.5,.29,.5,.43],[.29,.50,.43,.50],[.71,.50,.56,.50],[.50,.71,.50,.57],[.755,.24,.63,.16],
 ];
 for(const [fx,fy,side] of [[.866,.255,'right'],[.08,.547,'left']]){
  let best=null;
  for(let size=Math.floor(w*.051);size<=Math.ceil(w*.057);size++){
   for(let yy=Math.round(fy*h)-3;yy<=Math.round(fy*h)+4;yy++){
    for(let xx=Math.round(fx*w)-3;xx<=Math.round(fx*w)+4;xx++){
     let outer=0,inner=0;
     for(let i=0;i<pairs.length;i++){
      const [px,py,nx,ny]=pairs[i];
      const x=xx+Math.round(px*(size-1)),y=yy+Math.round(py*(size-1));
      const qx=xx+Math.round(nx*(size-1)),qy=yy+Math.round(ny*(size-1));
      const base=inkScore(qx,qy),baseL=level(qx,qy);
      let lit=false;
      for(let dr=-1;dr<=1;dr++)for(let dc=-1;dc<=1;dc++){
       const k=inkScore(x+dc,y+dr);
       if(k>base||k===2&&level(x+dc,y+dr)-baseL>=15||k===1&&Math.abs(level(x+dc,y+dr)-baseL)>=27)lit=true;
      }
      if(lit){if(i<12)outer++;else inner++;}
     }
     if(outer>=9&&inner>=3&&(!best||outer+inner>best.score))best={x:xx,y:yy,w:size,h:size,score:outer+inner};
    }
   }
  }
  if(!best)continue;
  const expectedX=side==='right'?Math.round(w*.725):Math.round(w*.080);
  const top=best.y+Math.round(w*.091),ht=Math.round(w*.032),wd=Math.round(w*.203);
  let count=0,cols=0,runs=0,active=false;
  for(let x=expectedX;x<expectedX+wd;x++){
   let hits=0;
   for(let y=top;y<top+ht;y++){
    const light=level(x,y);
    if(inkScore(x,y)===2&&Math.max(light-level(x,y-2),light-level(x,y+2),light-level(x-2,y),light-level(x+2,y))>=18)hits++;
   }
   count+=hits;
   if(hits>=1){cols++;if(!active)runs++;active=true}else active=false;
  }
  if(runs<5||cols<wd*.25||cols>wd*.88||count<wd*.33)continue;
  const handle={x:expectedX,y:top,width:wd,height:ht};
  const {score,...glyph}=best;
  const x=Math.min(glyph.x,handle.x)-2,y=glyph.y-2,right=Math.max(glyph.x+glyph.w,handle.x+handle.width)+2;
  hits.push({x,y,width:right-x,height:handle.y+handle.height-y+2,glyph,handle,family:'instagram-white-stamp',confidence:'review-only'});
 }
 return hits.length===1?{status:'candidate',region:hits[0]}:{status:hits.length?'ambiguous':'no-match'};
}
export function inspectInstagramFrames(frames,w,h){
 if(!Array.isArray(frames)||frames.length<2||frames.length>120)return {status:'unsupported'};
 const observations=[];
 for(let i=0;i<frames.length;i++){
  const result=detectInstagramStamp(frames[i],w,h);
  if(result.status==='unsupported'||result.status==='ambiguous')return {status:result.status};
  if(result.status==='candidate')observations.push({frame:i,...result.region});
 }
 return observations.length>=2?{status:'candidate',observations}:{status:'no-match'};
}