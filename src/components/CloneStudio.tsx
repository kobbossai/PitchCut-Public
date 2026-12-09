import VideoTransfer,{VideoDownload} from './VideoTransfer'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowDownToLine, ArrowRight, ArrowUp, Check, ChevronDown, CircleAlert, FileVideo, LoaderCircle, Play, Plus, Scissors, ShieldCheck, Trash2 } from 'lucide-react'
import { formatTime, renderDraft, type DraftSection } from '../lib/video'
import type { SaveFinished } from '../lib/finished-videos'
import { identifyReferenceStructure, transcribeMedia, type ReferenceStructure } from '../lib/analysis'
import { sendAppNotification } from '../lib/device'
import { readCloneDraft, saveCloneDraft, type CloneMedia } from '../lib/clone-storage'

type MediaFile = CloneMedia & { url: string }
type Guide = { hook: number; ending: number }

export default function CloneStudio({onFinished}:{onFinished:SaveFinished}) {
  const [reference, setReference] = useState<MediaFile | null>(null)
  const [referenceAnalysis, setReferenceAnalysis] = useState<ReferenceStructure | null>(null)
  const [ownClips, setOwnClips] = useState<MediaFile[]>([])
  const [guide, setGuide] = useState<Guide>({ hook: 3, ending: 3 })
  const [sections, setSections] = useState<DraftSection[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [busy, setBusy] = useState('')
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [restoring, setRestoring] = useState(true)
  const [storageError, setStorageError] = useState(false)
  const [result, setResult] = useState<{ url: string; blob: Blob } | null>(null)
  const referenceInput = useRef<HTMLInputElement>(null)
  const clipsInput = useRef<HTMLInputElement>(null)
  const urls = useRef(new Set<string>())
  const rememberURL = (url: string) => { urls.current.add(url); return url }
  useEffect(() => {
    let live = true
    const registered = urls.current
    const fromStored = (media: CloneMedia) => {
      const url = URL.createObjectURL(media.file)
      registered.add(url)
      return { ...media, url }
    }
    void readCloneDraft().then(saved => {
      if (!live || !saved) return
      const own = saved.ownClips.map(fromStored)
      setReference(saved.reference && fromStored(saved.reference))
      setReferenceAnalysis(saved.referenceAnalysis)
      setOwnClips(own)
      setGuide(saved.guide)
      setSelectedId(saved.selectedId)
      setSections(saved.sections.flatMap(({ sourceId, ...section }) => {
        const matching = own.find(media => media.id === sourceId)
        return matching ? [{ ...section, source: matching.file }] : []
      }))
    }).catch(() => { if (live) setStorageError(true) })
      .finally(() => { if (live) setRestoring(false) })
    return () => { live = false; for (const url of registered) URL.revokeObjectURL(url); registered.clear() }
  }, [])
  useEffect(() => {
    if (restoring || storageError) return
    const stored = ({ id, file, duration, width, height }: MediaFile): CloneMedia => ({ id, file, duration, width, height })
    void saveCloneDraft({
      reference: reference ? stored(reference) : null,
      referenceAnalysis, ownClips: ownClips.map(stored), guide, selectedId,
      sections: sections.flatMap(({ source, ...section }) => {
        const match = ownClips.find(media => media.file === source)
        return match ? [{ ...section, sourceId: match.id }] : []
      }),
    }).catch(() => setStorageError(true))
  }, [restoring, storageError, reference, referenceAnalysis, ownClips, guide, selectedId, sections])
  const selected = sections.find((section) => section.id === selectedId) ?? sections[0]
  const selectedMedia = ownClips.find((clip) => clip.file === selected?.source)
  const demoDuration = reference ? Math.max(0, reference.duration - guide.hook - guide.ending) : 0
  const draftDuration = useMemo(() => sections.reduce((sum, section) => sum + section.end - section.start, 0), [sections])

  const loadReference = async (file?: File) => {
    if (!file) return
    setBusy('Reading reference…'); setProgress(0); setError(''); setReferenceAnalysis(null)
    let media: MediaFile
    try { media = await readMedia(file) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Reference import failed.'); setBusy(''); return }
    rememberURL(media.url)
    setReference(media)
    const fallback = Math.min(3, media.duration * 0.15)
    const draftGuide={hook:fallback, ending:fallback}
    setGuide(draftGuide); setSections([]); setResult(null)
    try {
      const analysis = await transcribeMedia(file, (value, label) => { setProgress(value); setBusy(label) })
      const structure = identifyReferenceStructure(analysis, media.duration)
      setGuide({ hook: structure.hook, ending: structure.ending })
      setReferenceAnalysis(structure)
    } catch {
      setReferenceAnalysis({ ...draftGuide, transcript: '', note: 'Clear speech could not be analysed, so editable timing guides are ready instead. You can still create and export your draft.' })
    } finally { setBusy(''); setProgress(0) }
  }

  const loadOwnClips = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy('Reading your clips…'); setError('')
    try {
      const media: MediaFile[] = []
      for (const file of Array.from(files)) { const item = await readMedia(file); rememberURL(item.url); media.push(item) }
      setOwnClips((current) => [...current, ...media]); setSections([]); setResult(null)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Clip import failed.') }
    finally { setBusy('') }
  }

  const createDraft = () => {
    if (!reference || !ownClips.length) { setError('Choose a reference and at least one of your own clips.'); return }
    if (!Number.isFinite(guide.hook) || !Number.isFinite(guide.ending) || guide.hook <= 0 || guide.ending <= 0 || demoDuration <= 0) { setError('Hook, demo and ending each need a positive duration.'); return }
    setError(''); setResult(null)
    const created = buildDraft(ownClips, guide, demoDuration)
    setSections(created); setSelectedId(created[0]?.id ?? null)
  }

  const updateSection = (id: string, patch: Partial<DraftSection>) => {
    setSections((current) => current.map((section) => section.id === id ? { ...section, ...patch } : section))
    setResult(null)
  }

  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction
    if (target < 0 || target >= sections.length) return
    const next = [...sections]
    ;[next[index], next[target]] = [next[target], next[index]]
    setSections(next); setResult(null)
  }

  const exportController=useRef<AbortController|null>(null)
  const [exportProgress,setExportProgress]=useState<{percent?:number;eta?:number;finishing?:boolean}|null>(null)
  const exportDraft = async () => {
    if(exportController.current)return
    const controller=new AbortController();exportController.current=controller;setExportProgress({})
    setBusy('Building your new video…'); setProgress(0); setError('')
    try {
      const blob = await renderDraft(sections,(value,eta)=>{setProgress(value);setExportProgress({percent:Math.floor(value*100),eta})},controller.signal)
      controller.signal.throwIfAborted();setExportProgress({percent:99,finishing:true})
      if (result) URL.revokeObjectURL(result.url)
      setResult({ blob, url: rememberURL(URL.createObjectURL(blob)) })
      if(!await onFinished(blob,'PitchCut-clone.mp4','Clone'))setError('The MP4 was not saved to Library. Download it before closing.')
      sendAppNotification('Your original draft is ready', 'Your Clone draft has finished exporting.')
    } catch (reason) { setError(controller.signal.aborted?'Export cancelled. Your draft is unchanged.':reason instanceof Error ? reason.message : 'Draft export failed.') }
    finally { exportController.current=null;setExportProgress(null);setBusy(''); setProgress(0) }
  }

  if (restoring) return <p role="status">Restoring your Clone draft…</p>

  return <div className="pc-workspace pc-clone-workspace">
    {exportProgress&&<VideoTransfer label={exportProgress.finishing?"Finishing your video...":"Exporting Clone draft..."} percent={exportProgress.percent} eta={exportProgress.eta} onCancel={exportProgress.finishing?undefined:()=>exportController.current?.abort()}/>}
    {storageError && <p role="alert">This browser could not save the Clone draft. Download the video before closing.</p>}
    <section className="page-heading pc-workspace-heading">
      <div><p className="overline">REFERENCE-GUIDED CREATION</p><h1>Clone the structure.<br />Keep it yours.</h1><p>Map a reference’s hook, demo and ending, then make a new cut entirely from your own clips.</p></div>
      <div className="clone-shield"><ShieldCheck size={20} /><span>No reference footage<br />or audio in your export</span></div>
    </section>

    <div className="clone-steps">
      <section className="clone-card">
        <div className="step-number">1</div><div className="clone-card-title"><h2>Choose a reference</h2><p>Use it as a timing and story guide only.</p></div>
        {!reference ? <button className="clone-upload" onClick={() => referenceInput.current?.click()}><FileVideo size={25} /><span>Select reference video</span><small>Stays on this device</small></button> : <div className="reference-preview"><video src={reference.url} controls playsInline preload="metadata" /><div><strong>{reference.file.name}</strong><span>{formatTime(reference.duration)} · {reference.width} × {reference.height}</span><button className="text-button" onClick={() => referenceInput.current?.click()}>Replace reference</button></div></div>}
        <input ref={referenceInput} data-testid="reference-input" className="visually-hidden" type="file" accept="video/*" onChange={(event) => { void loadReference(event.target.files?.[0]); event.target.value = '' }} />
        {referenceAnalysis && <div className="reference-analysis" data-testid="reference-analysis"><strong>Reference structure guide</strong><p>{referenceAnalysis.note}</p>{referenceAnalysis.transcript && <details><summary>View detected transcript</summary><p>{referenceAnalysis.transcript}</p></details>}</div>}
        {reference && <details className="guide-editor pc-clone-guide" open><summary><h3>Review the story structure</h3><ChevronDown size={17} aria-hidden="true"/></summary><div className="guide-track" aria-label="Reference structure"><span style={{ width: `${guide.hook / reference.duration * 100}%` }}>HOOK</span><span style={{ width: `${demoDuration / reference.duration * 100}%` }}>DEMO</span><span style={{ width: `${guide.ending / reference.duration * 100}%` }}>ENDING</span></div><div className="form-grid"><label>Hook guide (seconds)<input aria-label="Hook guide" data-testid="hook-guide" type="number" min="0.1" step="0.1" value={Number(guide.hook.toFixed(2))} onChange={(e) => setGuide({ ...guide, hook: Number(e.target.value) })} /></label><label>Ending guide (seconds)<input aria-label="Ending guide" data-testid="ending-guide" type="number" min="0.1" step="0.1" value={Number(guide.ending.toFixed(2))} onChange={(e) => setGuide({ ...guide, ending: Number(e.target.value) })} /></label></div><p>Demo guide: <strong>{formatTime(demoDuration)}</strong>. These transcript-assisted boundaries remain editable; review them against the reference.</p></details>}
      </section>

      <section className="clone-card">
        <div className="step-number">2</div><div className="clone-card-title"><h2>Add your own clips</h2><p>Order them hook first, demo next, ending last.</p></div>
        <button className="clone-upload" onClick={() => clipsInput.current?.click()}><Plus size={25} /><span>Add your footage</span><small>One or multiple clips · your audio only</small></button>
        <input ref={clipsInput} data-testid="own-clips-input" className="visually-hidden" type="file" accept="video/*" multiple onChange={(event) => { void loadOwnClips(event.target.files); event.target.value = '' }} />
        {ownClips.length > 0 && <div className="own-clip-list">{ownClips.map((clip, index) => <div key={clip.id}><span>{index + 1}</span><video src={clip.url} muted preload="metadata" /><p><strong>{clip.file.name}</strong><small>{formatTime(clip.duration)}</small></p><button className="icon-button danger" aria-label={`Remove ${clip.file.name}`} onClick={() => { setOwnClips((current) => current.filter((item) => item.id !== clip.id)); setSections([]); setResult(null) }}><Trash2 size={16} /></button></div>)}</div>}
      </section>
    </div>

    <button className="button primary clone-create" data-testid="create-draft" disabled={!reference || !ownClips.length || !!busy} onClick={createDraft}><Scissors size={18} />Create my editable draft<ArrowRight size={18} /></button>

    {sections.length > 0 && <section className="draft-workspace">
      <div className="draft-heading"><div><p className="overline">NEW DRAFT</p><h2>Your footage, in that structure</h2><p>{formatTime(draftDuration)} total · edit the source range or reorder any section.</p></div><span className="draft-badge"><Check size={15} />100% your media</span></div>
      <div className="draft-grid"><div className="draft-sections">{sections.map((section, index) => <article key={section.id} className={selected?.id === section.id ? 'draft-section selected' : 'draft-section'} onClick={() => setSelectedId(section.id)}>
        <div className={`role-label ${section.role.toLowerCase()}`}>{section.role}</div><div className="section-info"><strong>{section.sourceName}</strong><span>{formatTime(section.start)} – {formatTime(section.end)} · {formatTime(section.end - section.start)} used</span></div><div className="reorder-buttons"><button className="icon-button" aria-label={`Move ${section.role} up`} disabled={index === 0} onClick={(e) => { e.stopPropagation(); move(index, -1) }}><ArrowUp size={16} /></button><button className="icon-button" aria-label={`Move ${section.role} down`} disabled={index === sections.length - 1} onClick={(e) => { e.stopPropagation(); move(index, 1) }}><ArrowDown size={16} /></button></div>
      </article>)}</div>
        {selected && selectedMedia && <div className="section-editor"><h3>Edit {selected.role.toLowerCase()} section</h3><video key={selectedMedia.url} src={selectedMedia.url} controls playsInline preload="metadata" /><label>Source clip<select value={selectedMedia.id} onChange={(e) => { const media = ownClips.find((clip) => clip.id === e.target.value); if (media) updateSection(selected.id, { source: media.file, sourceName: media.file.name, start: 0, end: Math.min(1, media.duration) }) }}>{ownClips.map((clip) => <option key={clip.id} value={clip.id}>{clip.file.name}</option>)}</select></label><div className="form-grid"><label>Start (seconds)<input type="number" min="0" max={selected.end - 0.1} step="0.1" value={Number(selected.start.toFixed(2))} onChange={(e) => updateSection(selected.id, { start: Math.max(0, Number(e.target.value)) })} /></label><label>End (seconds)<input type="number" min={selected.start + 0.1} max={selectedMedia.duration} step="0.1" value={Number(selected.end.toFixed(2))} onChange={(e) => updateSection(selected.id, { end: Math.min(selectedMedia.duration, Number(e.target.value)) })} /></label></div><button className="text-button danger-text" onClick={() => { setSections((current) => current.filter((section) => section.id !== selected.id)); setResult(null) }}><Trash2 size={15} />Remove this section</button></div>}
      </div>
      <div className="draft-export"><div><strong>Export a new vertical MP4</strong><span>720 × 1280 · H.264 · AAC · no watermark</span></div><button className="button primary" data-testid="export-draft" disabled={!!busy || !sections.length} onClick={() => void exportDraft()}><ArrowDownToLine size={18} />Export my draft</button></div>
    </section>}

    {(busy || error || result) && <div className="status-stack" aria-live="polite">{busy && <div className="status-message working"><LoaderCircle className="spin" size={19} /><div><strong>{busy}</strong><div className="progress-track"><span style={{ width: `${progress * 100}%` }} /></div></div></div>}{error && <div className="status-message error"><CircleAlert size={19} /><span>{error}</span></div>}{result && <div className="clone-result" data-testid="clone-export-complete"><div className="success-icon"><Check size={22} /></div><div><strong>Your original draft is ready</strong><span>Only your {ownClips.length} source clip{ownClips.length === 1 ? '' : 's'} were rendered.</span></div><video src={result.url} controls playsInline data-testid="clone-preview" /><VideoDownload className="button primary" href={result.url} download="pitchcut-clone-draft.mp4" data-testid="download-clone"><ArrowDownToLine size={18} />Download MP4</VideoDownload></div>}</div>}

    <details className="clone-ethics pc-clone-notes"><summary><Play size={17} aria-hidden="true"/><strong>Using a reference</strong><ChevronDown size={16} aria-hidden="true"/></summary><p><strong>Structure is the guide—not the content.</strong> Use references you have permission to study. Write your own hook and show your own genuine product experience.</p></details>
  </div>
}

function buildDraft(clips: MediaFile[], guide: Guide, demoDuration: number): DraftSection[] {
  if (clips.length === 1) {
    const clip = clips[0]
    const total = guide.hook + demoDuration + guide.ending
    const first = clip.duration * guide.hook / total
    const second = clip.duration * (guide.hook + demoDuration) / total
    return [
      { id: crypto.randomUUID(), role: 'Hook', source: clip.file, sourceName: clip.file.name, start: 0, end: first },
      { id: crypto.randomUUID(), role: 'Demo', source: clip.file, sourceName: clip.file.name, start: first, end: second },
      { id: crypto.randomUUID(), role: 'Ending', source: clip.file, sourceName: clip.file.name, start: second, end: clip.duration },
    ]
  }
  if (clips.length === 2) {
    const [hook, closer] = clips
    const split = closer.duration * demoDuration / (demoDuration + guide.ending)
    return [
      { id: crypto.randomUUID(), role: 'Hook', source: hook.file, sourceName: hook.file.name, start: 0, end: Math.min(hook.duration, guide.hook) },
      { id: crypto.randomUUID(), role: 'Demo', source: closer.file, sourceName: closer.file.name, start: 0, end: split },
      { id: crypto.randomUUID(), role: 'Ending', source: closer.file, sourceName: closer.file.name, start: split, end: closer.duration },
    ]
  }
  const result: DraftSection[] = []
  clips.forEach((clip, index) => {
    const role = index === 0 ? 'Hook' : index === clips.length - 1 ? 'Ending' : 'Demo'
    const target = role === 'Hook' ? guide.hook : role === 'Ending' ? guide.ending : clip.duration
    result.push({ id: crypto.randomUUID(), role, source: clip.file, sourceName: clip.file.name, start: 0, end: Math.min(clip.duration, target) })
  })
  return result
}

async function readMedia(file: File): Promise<MediaFile> {
  if (!file.type.startsWith('video/') && !/\.(mov|mp4|webm|m4v)$/i.test(file.name)) throw new Error(`${file.name} is not a supported video.`)
  const url = URL.createObjectURL(file)
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    const timeout = window.setTimeout(() => { cleanup(); URL.revokeObjectURL(url); reject(new Error(`Could not read ${file.name}.`)) }, 15000)
    const cleanup = () => { window.clearTimeout(timeout); video.removeAttribute('src'); video.load() }
    video.preload = 'metadata'; video.muted = true
    video.onloadedmetadata = () => {
      const media = { id: crypto.randomUUID(), file, url, duration: video.duration, width: video.videoWidth, height: video.videoHeight }
      cleanup(); resolve(media)
    }
    video.onerror = () => { cleanup(); reject(new Error(`This browser cannot decode ${file.name}.`)) }
    video.src = url
  })
}
