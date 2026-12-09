import type {AnchorHTMLAttributes} from 'react'
import {useState} from 'react'
import {createPortal} from 'react-dom'
import './ReelEditor.css'
export default function VideoTransfer({label,percent,eta,onCancel,onClose,download=false,layout='ring',progressLabel='Rendering progress'}:{label:string;percent?:number;eta?:number;onCancel?:()=>void;onClose?:()=>void;download?:boolean;layout?:'ring'|'bar';progressLabel?:string}){
const [furthest,setFurthest]=useState(0)
const whole=layout==='bar'?Math.max(furthest,percent??0):percent
if(layout==='bar'&&whole!==undefined&&whole>furthest)setFurthest(whole)
return createPortal(<section className="reel-export-progress" role="dialog" aria-modal="true" aria-label={download?'Video download':'Exporting Reel'} onKeyDown={e=>{if(e.key==='Escape'&&(onCancel||onClose)){e.preventDefault();(onCancel||onClose)?.()}else if(e.key==='Tab'){e.preventDefault()}}}>
        <div className="reel-export-progress-main">
          {layout==='ring'&&<div className="reel-export-ring" data-indeterminate={percent===undefined&&!download} aria-hidden="true">
            <svg viewBox="0 0 120 120"><circle className="reel-export-ring-track" cx="60" cy="60" r="53"/><circle className="reel-export-ring-value" cx="60" cy="60" r="53" pathLength="100" strokeDasharray={(download?0:percent??23)+' 100'}/></svg>
            <strong>{download?String.fromCharCode(8595):percent===undefined?'...':percent+'%'}</strong>
          </div>}
          {!download&&<progress className={layout==='bar'?'reel-export-whole-bar':'visually-hidden'} max={100} value={whole} aria-label={progressLabel}/>}
          {layout==='bar'&&<strong className="reel-export-whole-percent">{whole??0}%</strong>}
          <p className="reel-export-stage" role="status">{label}</p>
          {eta!==undefined&&<p className="reel-export-eta">About {eta>=60?Math.floor(eta/60)+'m ':''}{eta%60}s left</p>}
          {layout==='bar'&&eta===undefined&&(whole??0)<98&&<p className="reel-export-eta">Estimating time left...</p>}
          <p className="reel-export-keep-open">{download?'Keep the browser open and check its downloads. PitchCut cannot track saving after handoff.':'Keep PitchCut open and your screen unlocked until the export finishes.'}</p>
        </div>
        {onCancel||onClose?<button className="reel-export-stop" autoFocus type="button" onClick={onClose||onCancel}>{onClose?"Done":"Cancel export"}</button>:<div/>}
      </section>,document.body)
}
export function VideoDownload(props:AnchorHTMLAttributes<HTMLAnchorElement>){
 const [open,setOpen]=useState(false)
 return <><a {...props} onClick={e=>{props.onClick?.(e);if(!e.defaultPrevented)setOpen(true)}}/>{open&&<VideoTransfer download label="Download handed to your browser" onClose={()=>setOpen(false)}/>}</>
}
