import {useEffect,useRef,useState} from 'react'
import {Check,X,Copy,Pause,Play,RotateCcw} from 'lucide-react'
import {createPortal} from 'react-dom'
import {transitionChoices,type ReelTransition} from '../lib/reel-transitions'
import coast from '../assets/transition-coast.svg'
import hills from '../assets/transition-hills.svg'
import './ReelTransitionPicker.css'

const shortNames:Record<ReelTransition,string>={none:'None',fade:'Crossfade',slowfade:'Slow Fade',fadeblack:'Black Fade',fadewhite:'White Fade',wipeleft:'Left Wipe'}
const miniLabel:Record<ReelTransition,string>={none:'Instant switch',fade:'Quick blend',slowfade:'Longer blend',fadeblack:'Through black',fadewhite:'Through white',wipeleft:'Right to left'}
function Demo({kind}:{kind:ReelTransition}){
  return <span className="reel-demo-stage" data-effect={kind} aria-hidden="true">
    <span className="reel-demo-shot reel-demo-a"><img src={coast} alt="" draggable={false}/><strong>A</strong></span>
    <span className="reel-demo-shot reel-demo-b"><img src={hills} alt="" draggable={false}/><strong>B</strong></span>
    <span className="reel-demo-matte"/>
    <span className="reel-demo-edge"/>
  </span>
}
const middle:Record<ReelTransition,string>={none:'CUT',fade:'MIX',slowfade:'SLOW',fadeblack:'BLACK',fadewhite:'WHITE',wipeleft:'LEFT'}
function Storyboard({kind}:{kind:ReelTransition}){
  return <span className="reel-story" data-story={kind} aria-hidden="true">
    <span className="reel-story-a">A</span>
    <span className="reel-story-middle"><i/><b/>{middle[kind]}</span>
    <span className="reel-story-b">B</span>
  </span>
}
export default function ReelTransitionPicker({join,selected,onSelect,onApplyAll,onClose}:{
  join:number;selected:ReelTransition;onSelect:(kind:ReelTransition)=>void;onApplyAll:()=>void;onClose:()=>void
}){
  const dialog=useRef<HTMLDialogElement>(null)
  const opened=useRef(0)
  const [paused,setPaused]=useState(false),[example,setExample]=useState(0)
  useEffect(()=>{
    const el=dialog.current
    if(!el)return
    el.showModal()
    opened.current=Date.now()
    return ()=>{if(el.open)el.close()}
  },[])
  const choice=transitionChoices.find(option=>option.kind===selected)
  return createPortal(<dialog ref={dialog} className="reel-transition-modal reel-transition-polished" data-previews-paused={paused} aria-labelledby="reel-transition-title"
    onCancel={e=>{e.preventDefault();onClose()}} onClick={e=>{if(e.target===e.currentTarget&&Date.now()-opened.current>200)onClose()}}>
    <section className="reel-transition-panel">
      <div className="reel-transition-grabber" aria-hidden="true"/>
      <header className="reel-transition-heading">
        <button type="button" className="reel-transition-close" aria-label="Close transitions" onClick={onClose}><X size={21}/></button>
        <div><h2 id="reel-transition-title">Transitions</h2><p>Clip {join} <span aria-hidden="true">/</span><span className="reel-transition-sr">to</span> {join+1}</p></div>
        <button type="button" className="reel-transition-done" aria-label="Done" onClick={onClose}><Check size={24}/></button>
      </header>
      <div className="reel-transition-apply-row">
        <button type="button" onClick={onApplyAll}><span className="reel-transition-apply-icon" aria-hidden="true"><Copy size={15}/></span>Apply to all joins</button>
        <button type="button" className="reel-transition-motion" aria-label={paused?'Play transition previews':'Pause transition previews'} aria-pressed={paused} onClick={()=>setPaused(value=>!value)}>{paused?<Play size={14}/>:<Pause size={14}/>}<span>{paused?'Play previews':'Pause previews'}</span></button>
      </div>
      <div className="reel-demo-spotlight" role="group" aria-label="Selected transition demonstration">
        <div className="reel-demo-window"><Demo key={selected+':'+example} kind={selected}/><span className="reel-demo-badge" data-badge={selected}>{middle[selected]}</span></div>
        <div className="reel-demo-explain"><strong>{shortNames[selected]}</strong><span aria-live="polite">{choice?.description}</span>
          <button type="button" aria-label="Replay selected transition preview" onClick={()=>{setPaused(false);setExample(n=>n+1)}}><RotateCcw size={14}/>Replay demo</button>
        </div>
      </div>
      <div role="group" aria-label="Transition choices" className="reel-transition-grid">
        {transitionChoices.map(option=><button key={option.kind} type="button" data-transition-kind={option.kind}
          className="reel-transition-choice" aria-pressed={selected===option.kind}
          aria-label={option.name} title={option.description} onClick={()=>{onSelect(option.kind);setExample(n=>n+1)}}>
          <span className="reel-transition-picture" aria-hidden="true">
            <Storyboard kind={option.kind}/>
            <span className="reel-transition-selected"><Check size={11} strokeWidth={3}/></span>
          </span>
          <strong>{shortNames[option.kind]}</strong><small>{miniLabel[option.kind]}</small>
        </button>)}
      </div>
    </section>
  </dialog>,document.body)
}
