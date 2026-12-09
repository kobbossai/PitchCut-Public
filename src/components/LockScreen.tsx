import { useCallback, useEffect, useRef, useState } from 'react'
import { LockKeyhole, Scissors } from 'lucide-react'
import { deviceLockPinLength, verifyDeviceLock } from '../lib/device'

export default function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const [pin,setPin]=useState(''),[error,setError]=useState(''),[checking,setChecking]=useState(false)
  const [length]=useState(deviceLockPinLength)
  const latest=useRef(''), last=useRef(''), running=useRef(false), done=useRef(false)
  const attempt=useCallback(async(value:string,final:boolean)=>{
    if(value.length<4||running.current||done.current)return
    running.current=true;last.current=value;setChecking(true);setError('')
    try{
      const valid=await verifyDeviceLock(value)
      if(value!==latest.current)return
      if(valid){done.current=true;onUnlock()}
      else if(final){setError('That PIN is not correct. Try again.');latest.current='';setPin('')}
    }catch{if(value===latest.current)setError('PitchCut could not check the PIN. Try again.')}
    finally{running.current=false;if(!done.current)setChecking(false)}
  },[onUnlock])
  useEffect(()=>{
    if(checking||last.current===pin||pin.length<4||(length!==null&&pin.length<length))return
    const timer=window.setTimeout(()=>{void attempt(pin,length!==null||pin.length===12)},length===null?375:80)
    return()=>window.clearTimeout(timer)
  },[pin,length,attempt,checking]) // Changing digits cancels the pending check. Older locks have no known length until success.
  return <main className="lock-screen"><form onSubmit={event=>{event.preventDefault();void attempt(pin,true)}}>
    <span className="brand-mark"><Scissors size={22}/></span><p className="overline">PITCHCUT</p>
    <h1>Locked on this device</h1><p>Enter your screen-lock PIN to open your projects.</p>
    <label htmlFor="unlock-pin">Screen-lock PIN</label>
    <input id="unlock-pin" data-testid="unlock-pin" type="password" inputMode="numeric" autoComplete="current-password" autoFocus
      value={pin} onChange={e=>{const next=e.target.value.replace(/\D/g,'').slice(0,length??12);latest.current=next;last.current="";setPin(next);setError('')}} required/>
    <button type="submit" className="button primary full" data-testid="unlock-app" disabled={checking||pin.length<4}><LockKeyhole size={18}/>{checking?'Checking...':'Unlock PitchCut'}</button>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <small>This is a local screen lock, not your TikTok password.</small>
  </form></main>
}
