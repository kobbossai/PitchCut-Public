import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, Circle, LoaderCircle, Square, SwitchCamera, X } from 'lucide-react'
import { filmCommand, recognitionConstructor } from '../lib/film-voice'
import type { Recognition } from '../lib/film-voice'
import './FilmWithScript.css'
import { rearLensOptions } from '../lib/camera-lenses'

function releaseVoice(ref: { current: Recognition | null }) {
  const voice = ref.current
  ref.current = null
  if (!voice) return
  voice.onresult = null; voice.onerror = null; voice.onstart = null; voice.onend = null
  try { voice.abort() } catch { /* The browser already ended this session. */ }
}

export default function CameraRecorder({ open, onClose, onFile }: { open: boolean; onClose: () => void; onFile: (file: File) => Promise<void> }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const voiceRef = useRef<Recognition | null>(null)
  const lastVoiceRef = useRef({ command: '', at: 0 })
  const [status, setStatus] = useState('Requesting camera access.')
  const [error, setError] = useState('')
  const [recording, setRecording] = useState(false)
  const [saving, setSaving] = useState(false)
  const [ready, setReady] = useState(false)
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user')
  const defaultRearId = useRef('')
  const [lensId, setLensId] = useState<string | null>(null)
  const [lensRetry, setLensRetry] = useState(0)
  const [cameraId, setCameraId] = useState('')
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [lensNotice, setLensNotice] = useState('')
  const rear = rearLensOptions(devices)
  const standardRearId = rear.standard?.deviceId ?? (defaultRearId.current !== rear.ultraWide?.deviceId ? defaultRearId.current : '')

  const [script, setScript] = useState('')
  const [line, setLine] = useState(0)
  const [auto, setAuto] = useState(false)
  const [seconds, setSeconds] = useState(5)
  const [voiceOn, setVoiceOn] = useState(false)
  const [voiceNote, setVoiceNote] = useState('')
  const lines = script.split(/\r?\n/).map((part) => part.trim()).filter(Boolean)
  const end = Math.max(0, lines.length - 1)
  const endRef = useRef(end)
  useEffect(() => { endRef.current = end }, [end])
  const moveLine = useCallback((delta: number) => setLine((i) => Math.min(endRef.current, Math.max(0, i + delta))), [])
  const stopVoice = useCallback((note = '') => {
    releaseVoice(voiceRef)
    setVoiceOn(false)
    setVoiceNote(note)
  }, [])

  useEffect(() => {
    if (!open) return
    const previouslyFocused = document.activeElement
    return () => {
      releaseVoice(voiceRef)
      setAuto(false); setVoiceOn(false); setVoiceNote('')
      if (previouslyFocused instanceof HTMLElement && previouslyFocused.isConnected) previouslyFocused.focus()
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setStatus('Requesting camera access.'); setError(''); setRecording(false); setSaving(false); setReady(false)
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('This browser cannot record here. Use Add clips to film with your phone camera or import a video.')
      setStatus('')
      return
    }
    setLensNotice('')
    const openCamera = (deviceId?: string) => navigator.mediaDevices.getUserMedia({
      video: { ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: facingMode } }), width: { ideal: 1080 }, height: { ideal: 1920 } },
      audio: { echoCancellation: true, noiseSuppression: true },
    })
    const startPreview = async () => {
      if (!lensId) return openCamera()
      try {
        const stream = await openCamera(lensId)
        const reportedId = stream.getVideoTracks()[0]?.getSettings().deviceId
        if (!reportedId || reportedId === lensId) return stream
        stream.getTracks().forEach(track => track.stop())
      } catch {
        // That lens can disappear after enumeration, particularly after resuming the app.
      }
      if (cancelled) throw new Error('Camera selection cancelled.')
      setLensNotice('That lens could not be opened. Using the default rear camera.')
      return openCamera()
    }
    startPreview().then((stream) => {
      if (cancelled) { stream.getTracks().forEach((track) => track.stop()); return }
      streamRef.current = stream
      const track = stream.getVideoTracks()[0]
      if (facingMode === 'environment' && !lensId) defaultRearId.current = track?.getSettings().deviceId ?? ''
      setCameraId(track?.getSettings().deviceId ?? (lensId && track?.label && /ultra[\s-]*wide/i.test(track.label) ? lensId : ''))
      if (videoRef.current) { videoRef.current.srcObject = stream; void videoRef.current.play().catch(() => undefined) }
      setReady(true)
      setStatus('Camera ready.')
      void navigator.mediaDevices.enumerateDevices?.().then(list => { if (!cancelled) setDevices(list) }).catch(() => { if (!cancelled) setDevices([]) })
    }).catch((reason: unknown) => {
      if (cancelled) return
      const denied = reason instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(reason.name)
      setError(denied ? 'Camera or microphone access was blocked. Allow both in browser settings or use Add clips.' : 'No working camera and microphone were found. Use Add clips instead.')
      setStatus('')
    })
    return () => {
      cancelled = true
      const recorder = recorderRef.current
      recorderRef.current = null
      if (recorder) {
        recorder.ondataavailable = null; recorder.onstop = null; recorder.onerror = null
        if (recorder.state !== 'inactive') recorder.stop()
      }
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
  }, [open, facingMode, lensId, lensRetry])

  useEffect(() => {
    if (!open) return
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape' && !recording && !saving) onClose() }
    const hidden = () => {
      if (document.visibilityState !== 'hidden') return
      if (voiceRef.current) stopVoice('Voice controls paused. Turn them back on to use them.')
      setAuto(false)
    }
    window.addEventListener('keydown', close)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('keydown', close)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [open, recording, saving, onClose, stopVoice])

  useEffect(() => {
    if (!open || !auto || line >= end) return
    const id = window.setTimeout(() => moveLine(1), seconds * 1000)
    return () => window.clearTimeout(id)
  }, [auto, end, line, moveLine, open, seconds])

  const finish = useCallback(() => {
    const recorder = recorderRef.current
    if (!recorder || recorder.state !== 'recording') return
    stopVoice()
    setAuto(false)
    setSaving(true)
    setStatus('Saving your recording.')
    recorder.stop()
  }, [stopVoice])

  const toggleVoice = () => {
    if (voiceRef.current) { stopVoice('Voice controls off.'); return }
    const API = recognitionConstructor()
    if (!API) return
    let voice: Recognition
    try {
      voice = new API()
      voiceRef.current = voice
      lastVoiceRef.current = { command: '', at: 0 }
      voice.lang = 'en-GB'
      voice.continuous = true
      voice.interimResults = false
      voice.onstart = () => setVoiceNote('Listening for PitchCut commands.')
      voice.onerror = () => stopVoice('Voice controls unavailable right now. The manual buttons still work.')
      voice.onend = () => stopVoice('Voice listening ended. Turn it back on to use it.')
      voice.onresult = (event) => {
        if (voiceRef.current !== voice || document.visibilityState === 'hidden') return
        for (let index = event.resultIndex; index < event.results.length; index++) {
          const result = event.results[index]
          if (!result?.isFinal) continue
          const command = filmCommand(result[0]?.transcript ?? '')
          if (!command) continue
          const now = Date.now(), last = lastVoiceRef.current
          if (last.command === command && now - last.at < 1000) continue
          lastVoiceRef.current = { command, at: now }
          if (command === 'stop') { finish(); return }
          moveLine(1)
        }
      }
      setVoiceOn(true)
      setVoiceNote('Starting voice controls.')
      voice.start()
    } catch {
      stopVoice('Voice controls could not start. Use the manual buttons.')
    }
  }

  if (!open) return null

  const start = () => {
    const stream = streamRef.current
    if (!stream || (recorderRef.current && recorderRef.current.state !== 'inactive')) return
    setError('')
    try {
      const mimeType = [
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/mp4',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ].find((type) => MediaRecorder.isTypeSupported(type)) ?? ''
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 4_000_000 } : { videoBitsPerSecond: 4_000_000 })
      const chunks: Blob[] = []
      recorderRef.current = recorder
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data) }
      recorder.onerror = () => {
        recorder.onstop = null
        stopVoice(); setAuto(false); setRecording(false); setSaving(false)
        setStatus(''); setError('Recording stopped unexpectedly. Try again or use Add clips.')
      }
      recorder.onstop = () => {
        stopVoice(); setAuto(false); setRecording(false)
        const type = recorder.mimeType || mimeType || 'video/webm'
        const extension = type.includes('mp4') ? 'mp4' : 'webm'
        const blob = new Blob(chunks, { type })
        if (!blob.size) { setError('No video was captured. Please try again.'); setSaving(false); setStatus(''); return }
        setSaving(true); setStatus('Saving your recording.')
        const file = new File([blob], 'camera-' + new Date().toISOString().replace(/[:.]/g, '-') + '.' + extension, { type })
        void onFile(file).then(onClose).catch(() => {
          setError('The recording could not be imported. Try again or use Add clips.')
          setSaving(false); setStatus('')
        })
      }
      recorder.start(250)
      setRecording(true); setStatus('Recording. Tap Finish recording when done.')
    } catch { setError('This browser could not start the recorder. Try Add clips instead.') }
  }

  const flipCamera = () => {
    stopVoice()
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    setReady(false)
    setLensId(null)
    setFacingMode((current) => current === 'user' ? 'environment' : 'user')
  }

  const selectRearLens = (id: string | null) => {
    if (recording || saving || !ready || (id === lensId && !lensNotice)) return
    stopVoice()
    setReady(false)
    setLensId(id)
    if (id === lensId) setLensRetry(n => n + 1)
  }
  const voiceSupported = Boolean(recognitionConstructor())

  return <div className="camera-overlay" role="dialog" aria-modal="true" aria-labelledby="camera-title" onMouseDown={(event) => { if (event.target === event.currentTarget && !recording && !saving) onClose() }}>
    <div className="camera-dialog pitchcut-film">
      <div className="camera-head"><div><p className="overline">CAMERA</p><h2 id="camera-title">Film with script</h2></div><button className="icon-button" aria-label="Close camera" disabled={recording || saving} onClick={onClose}><X size={20} /></button></div>
      <div className="camera-viewfinder">
        <video ref={videoRef} className={'camera-feed' + (facingMode === 'user' ? ' mirrored' : '')} autoPlay muted playsInline data-testid="camera-feed" />
        <button className="button secondary camera-flip" data-testid="flip-camera" aria-label={'Flip to ' + (facingMode === 'user' ? 'rear' : 'front') + ' camera'} disabled={!ready || recording || saving} onClick={flipCamera}><SwitchCamera size={19} />Flip camera</button>
        {lines.length > 0 && <div className="film-prompt">
          <small>Line {line + 1} of {lines.length}</small>
          <div key={line} className="film-prompt-line" data-testid="film-current-line" tabIndex={0} aria-label="Current script line">{lines[line]}</div>
        </div>}
      </div>
      {lines.length > 0 && <div className="film-line-controls" aria-label="Teleprompter controls">
        <button type="button" className="button secondary" onClick={() => moveLine(-1)} disabled={line <= 0 || saving}>Previous line</button>
        <button type="button" className="button secondary" aria-pressed={auto && line < end} onClick={() => {
          if (line >= end) setLine(0)
          setAuto((running) => line >= end || !running)
        }} disabled={lines.length < 2 || saving}>{auto && line < end ? 'Pause scroll' : 'Auto-scroll'}</button>
        <button type="button" className="button secondary" onClick={() => moveLine(1)} disabled={line >= end || saving}>Next line</button>
      </div>}
      {facingMode === 'environment' && rear.ultraWide && <div className="film-lens-controls" role="group" aria-label="Rear camera lenses">
        {standardRearId && <button type="button" className="button secondary" disabled={!ready || recording || saving}
          aria-pressed={cameraId === standardRearId}
          onClick={() => selectRearLens(standardRearId)}>{rear.standard ? '1x' : 'Standard rear'}</button>}
        <button type="button" className="button secondary" disabled={!ready || recording || saving}
          aria-pressed={cameraId === rear.ultraWide.deviceId && !lensNotice}
          onClick={() => selectRearLens(rear.ultraWide!.deviceId)}>0.5x ultra-wide</button>
      </div>}
      {lensNotice && <p className="film-lens-note" role="status">{lensNotice}</p>}
      {facingMode === 'environment' && ready && !rear.ultraWide && <p className="film-lens-note">If your browser doesn?t offer 0.5x here, film at 0.5x in Camera and bring it in with Add clips.</p>}
      <div className="camera-status" aria-live="polite">{recording && <span className="recording-dot" />}{status}</div>
      {error && <div className="camera-error" role="alert"><Circle size={16} />{error}</div>}
      <div className="camera-controls">
        {!recording ? <button type="button" className="button primary" data-testid="start-recording" disabled={!ready || saving} onClick={start}>{saving ? <LoaderCircle className="spin" size={18} /> : <Camera size={18} />}{saving ? 'Saving...' : 'Start recording'}</button> : <button type="button" className="button record-stop" data-testid="stop-recording" disabled={saving} onClick={finish}><Square size={17} fill="currentColor" />Finish recording</button>}
        <button type="button" className="button secondary" disabled={recording || saving} onClick={onClose}>Cancel</button>
      </div>
      <details className="film-settings">
        <summary>Script and voice settings</summary>
        <div className="film-settings-content">
          <label>Script, one line at a time
            <textarea rows={3} maxLength={12000} value={script} disabled={recording || saving} placeholder={'Paste or type your script.\nPut each beat on a new line.'} onChange={(event) => {
              setScript(event.target.value); setLine(0); setAuto(false)
            }} />
          </label>
          <label>Auto-scroll pace
            <select value={seconds} onChange={(event) => setSeconds(Number(event.target.value))}>
              <option value={3}>3 seconds per line</option><option value={5}>5 seconds per line</option><option value={8}>8 seconds per line</option><option value={12}>12 seconds per line</option>
            </select>
          </label>
          <p>Voice control is optional. The browser may send microphone audio to its speech service. Say “PitchCut next line” or “PitchCut stop recording”. Commands spoken while filming may be audible in the clip.</p>
          <button type="button" className="button secondary" onClick={toggleVoice} aria-pressed={voiceOn} disabled={!ready || saving || !voiceSupported}>{voiceOn ? 'Turn voice controls off' : 'Enable voice controls'}</button>
          <p role="status">{voiceSupported ? voiceNote : 'Voice recognition is unavailable in this browser. Use the manual buttons.'}</p>
        </div>
      </details>
    </div>
  </div>
}
