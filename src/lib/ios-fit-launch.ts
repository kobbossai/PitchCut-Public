// Reset stale Home Screen zoom without changing the approved layout or blocking pinch zoom.
const fitViewport='width=device-width, initial-scale=1, viewport-fit=cover'
const atOne='width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, viewport-fit=cover'
export function fitIphoneLaunch(){
 const nav=navigator as Navigator&{standalone?:boolean}
 if(!/iPhone|iPod/.test(nav.userAgent)||!(nav.standalone===true||matchMedia('(display-mode: standalone)').matches))return
 const root=document.documentElement
 root.classList.add('pc-ios-home')
 const meta=document.querySelector<HTMLMetaElement>('meta[name="viewport"]'),vp=window.visualViewport
 if(!meta||!vp)return
 let userActive=false,done=false
 for(const kind of ['touchstart','pointerdown','keydown','wheel'])window.addEventListener(kind,()=>{userActive=true},{passive:true,once:true,capture:true})
 const refresh=()=>{
  const s=vp.scale
  if(s<=1.025){clear();return}
  const width=vp.width*s
  if(!Number.isFinite(width)||width<280||width>850)return
  root.style.setProperty('--pc-fit-inverse',String(1/s))
  root.style.setProperty('--pc-fit-width',width+'px')
  root.style.setProperty('--pc-fit-left',vp.offsetLeft*s+'px')
  root.style.setProperty('--pc-fit-top',vp.offsetTop*s+'px')
  root.style.setProperty('--pc-fit-bottom',Math.max(0,window.innerHeight-vp.height-vp.offsetTop)*s+'px')
  root.classList.add('pc-fit-fallback')
 }
 const clear=()=>{
  root.classList.remove('pc-fit-fallback')
  for(const n of ['inverse','width','left','top','bottom'])root.style.removeProperty('--pc-fit-'+n)
  vp.removeEventListener('resize',refresh);vp.removeEventListener('scroll',refresh)
  window.removeEventListener('gesturestart',clear)
  window.removeEventListener('touchstart',pinch)
 }
 const pinch=(event:TouchEvent)=>{if(event.touches.length>1)clear()}
 const tryFit=()=>{
  if(done||userActive||!Number.isFinite(vp.scale)||vp.scale<=1.025)return
  done=true
  const previous=meta.content
  meta.content=atOne
  requestAnimationFrame(()=>{window.scrollTo(0,0)
   requestAnimationFrame(()=>{
    meta.content=previous||fitViewport;window.scrollTo(0,0)
    requestAnimationFrame(()=>{
     if(vp.scale<=1.025||userActive)return
     refresh()
     if(!root.classList.contains('pc-fit-fallback'))return
     vp.addEventListener('resize',refresh,{passive:true});vp.addEventListener('scroll',refresh,{passive:true})
     window.addEventListener('gesturestart',clear,{passive:true});window.addEventListener('touchstart',pinch,{passive:true})
    })
   })
  })
 }
 tryFit()
 window.addEventListener('pageshow',tryFit,{once:true})
 requestAnimationFrame(tryFit)
 setTimeout(tryFit,120)
 setTimeout(tryFit,350)
}
