import InstagramDownloader from './components/InstagramDownloader'
import {checkPublicUpdate} from './lib/public-update'
import VideoTransfer,{VideoDownload} from './components/VideoTransfer'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowDownToLine, ArrowLeft, ArrowRight, CalendarDays, Check, ChevronRight, ChevronDown,
  CircleAlert, Clock3, CopyPlus, FileVideo, Film, FolderOpen, Import, Link2, LoaderCircle,
  Package, Plus, Share2, Youtube, Instagram, Facebook, Redo2, RefreshCw, RotateCcw, Scissors, Settings2, Sparkles, Trash2, Undo2, Upload,
} from 'lucide-react'
import '@fontsource-variable/manrope'
import '@fontsource/archivo-black/400.css'
import './App.css'
import CloneStudio from './components/CloneStudio'
import CombineStudio from './components/CombineStudio'
import AutoBuild from './components/AutoBuild'
import LongShorts from './components/LongShorts'
import FinishedMedia from './components/FinishedMedia'
import ReelArchives from './components/ReelArchives'
import ReelEditor from './components/ReelEditor'
import { listFinishedVideos, saveFinishedVideo, deleteFinishedVideo, type FinishedVideo, type SaveFinished } from './lib/finished-videos'
import SmartEditor from './components/SmartEditor'
import CameraRecorder from './components/CameraRecorder'
import { captionsAfterTranscriptCuts } from './lib/caption-words'
import { isTranscriptCut } from './lib/word-edit'
import { safePlaybackSpeed, studioSpeeds } from './lib/video'
import AppSettings from './components/AppSettings'
import LockScreen from './components/LockScreen'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { hasDeviceLock, sendAppNotification } from './lib/device'
import { defaultSilenceSettings } from './lib/export-rules'
import {
  detectSilence, formatTime, renderVideo, splitSegments, totalDuration, warmEngine,
  type Segment, type SilenceSettings,
} from './lib/video'
import { deleteStoredClip, listClips, saveClip, type StoredClip } from './lib/storage'
import { applyAnalysisCuts, makeCaptions, transcribeMedia } from './lib/analysis'
import { downloadProjectBackup, readProjectBackup } from './lib/backup'
import { readCloneDraft, saveCloneDraft } from './lib/clone-storage'
import { calendarFile, parseProductCsv, type Product, type ScheduledPost } from './lib/products'

type View = 'reel' | 'build' | 'studio' | 'clone' | 'library' | 'products' | 'planner'
type Clip = StoredClip & { url: string }
type ExportState = { url: string; blob: Blob; name: string } | null

const defaultSettings: SilenceSettings = defaultSilenceSettings
const views: Array<{ id: View; label: string; icon: typeof Film }> = [
  { id: 'studio', label: 'Studio', icon: Film },
  { id: 'build', label: 'Build', icon: Sparkles },
  { id: 'reel', label: 'Reel Edit', icon: Scissors },
  { id: 'clone', label: 'Clone', icon: CopyPlus },
  { id: 'library', label: 'Library', icon: FolderOpen },
  { id: 'products', label: 'Socials', icon: Share2 },
]

function readLocal<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? '') as T } catch { return fallback }
}

export default function App() {
  const [view, setView] = useState<View>(() => {
    const link=new URLSearchParams(window.location.search).get('tool')
    switch(link){
      case 'auto-build':return 'build'
      case 'reel-edit':return 'reel'
      case 'clone':return 'clone'
      case 'library':return 'library'
      case 'socials':return 'products'
      default:return 'studio'
    }
  })
  useLayoutEffect(() => {
    if (view !== 'reel' || !matchMedia('(max-width: 760px)').matches) return
    if (document.activeElement instanceof HTMLElement && document.activeElement.matches('input, textarea, select')) document.activeElement.blur()
    window.scrollTo(0, 0)
    const isHome = (navigator as Navigator & { standalone?: boolean }).standalone === true
    if (isHome) document.documentElement.classList.add('ios-reel-home')
    return () => document.documentElement.classList.remove('ios-reel-home')
  }, [view])
  const [libraryStart,setLibraryStart]=useState<'originals'|'finished'>('originals')
  const [clips, setClips] = useState<Clip[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [reelBusy, setReelBusy] = useState(false)
  const [reelVisited, setReelVisited] = useState(() => view === 'reel')
  const [reelToOpen,setReelToOpen]=useState('')
  const [cleanedToEdit,setCleanedToEdit]=useState<FinishedVideo|null>(null)
  const clearCleanedToEdit=useCallback(()=>setCleanedToEdit(null),[])
  const clearReelToOpen=useCallback(()=>setReelToOpen(''),[])
  const openSavedReel=(id:string)=>{
    if(reelBusy||busy||locked)return
    setCleanedToEdit(null);setReelToOpen(id);setReelVisited(true);setView('reel');setError('')
  }
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [exports, setExports] = useState<Record<string, ExportState>>({})
  const [finishedVideos,setFinishedVideos]=useState<FinishedVideo[]>([])
  const [finishedReadError,setFinishedReadError]=useState(false)
  const [history, setHistory] = useState<Record<string, { past: Segment[][]; future: Segment[][] }>>({})
  const [products, setProducts] = useState<Product[]>(() => readLocal('pitchcut-products', []))
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [locked, setLocked] = useState(hasDeviceLock())
  const [updateMessage, setUpdateMessage] = useState('')
  const videoRef = useRef<HTMLVideoElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [scriptCameraOpen, setScriptCameraOpen] = useState(false)
  const exportController=useRef<AbortController|null>(null)
  const [studioExport,setStudioExport]=useState<{percent?:number;eta?:number;finishing?:boolean}|null>(null)
  const [combineOpen,setCombineOpen]=useState(false)
  const [shortsOpen,setShortsOpen]=useState(false)
  const [autoBuildOpen,setAutoBuildOpen]=useState(false)
  const closeAutoBuild=useCallback(()=>setAutoBuildOpen(false),[])
  const [lastImport,setLastImport]=useState<string[]>([])
  const closeCombine=useCallback(()=>setCombineOpen(false),[])
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null)
  const speechJob = useRef<AbortController | null>(null)
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, registration) { registrationRef.current = registration ?? null },
  })
  const active = clips.find((clip) => clip.id === activeId) ?? null
  useEffect(()=>{
    let live=true
    void listFinishedVideos().then(items=>{
      if(live)setFinishedVideos(current=>[...current,...items.filter(item=>!current.some(v=>v.id===item.id))].sort((a,b)=>b.createdAt-a.createdAt))
    }).catch(()=>{if(live)setFinishedReadError(true)})
    return ()=>{live=false}
  },[])
  const archiveFinished = useCallback<SaveFinished>(async(blob,name,kind)=>{
    const entry:FinishedVideo={id:crypto.randomUUID(),blob,name,kind,createdAt:Date.now()}
    try{
      await saveFinishedVideo(entry)
      setFinishedVideos(items=>[entry,...items])
      return true
    }catch{return false}
  },[])
  const removeFinished=async(video:FinishedVideo)=>{
    if(!window.confirm('Remove this finished video from PitchCut? Original clips and previously downloaded files won’t be changed.'))return
    try{await deleteFinishedVideo(video.id);setFinishedVideos(items=>items.filter(v=>v.id!==video.id))}
    catch{setError('Could not remove this finished video. Nothing was deleted.')}
  }

  useEffect(() => {
    listClips().then((stored) => {
      const restored = stored.map((clip) => ({ ...clip, url: URL.createObjectURL(clip.file) }))
      setClips(restored)
      if (restored[0]) setActiveId(restored[0].id)
    }).catch(() => setError('Saved projects could not be restored. You can still import and edit new clips.'))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { localStorage.setItem('pitchcut-products', JSON.stringify(products)) }, [products])
  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(''), 4500)
    return () => window.clearTimeout(timeout)
  }, [notice])

  const checkForUpdate = async () => {
    setUpdateMessage('')
    try {
      if (needRefresh) { await updateServiceWorker(true); setUpdateMessage('Update installed. PitchCut is refreshing.'); return }
      const registration = registrationRef.current ?? await navigator.serviceWorker?.getRegistration()
      if (!registration) { setUpdateMessage(await checkPublicUpdate()); return }
      await registration.update()
      if (registration.waiting || needRefresh) { await updateServiceWorker(true); setUpdateMessage('Update installed. PitchCut is refreshing.') }
      else setUpdateMessage(await checkPublicUpdate())
    } catch { setUpdateMessage('Could not check right now. Check your connection and try again.') }
  }

  const updateClip = useCallback((id: string, patch: Partial<Clip>) => {
    if (patch.segments || patch.captions || patch.speed !== undefined) {
      setExports((current) => {
        if (!current[id]) return current
        URL.revokeObjectURL(current[id].url)
        const next = { ...current }
        delete next[id]
        return next
      })
    }
    setClips((current) => current.map((clip) => {
      if (clip.id !== id) return clip
      const updated = { ...clip, ...patch }
      const stored = { ...updated } as Partial<Clip>
      delete stored.url
      void saveClip(stored as StoredClip).catch(() => setError('This browser could not save the project. Export before closing the tab.'))
      return updated
    }))
  }, [])

  const importFiles = useCallback(async (files: FileList | File[], onFirst?: (clip: Clip) => void, origin:StoredClip['origin']='imported', stayInBuild=false) => {
    setError('')
    const videos = Array.from(files).filter((file) => file.type.startsWith('video/') || /\.(mov|mp4|webm|m4v)$/i.test(file.name))
    if (!videos.length) { setError('Choose a video file such as MP4, MOV or WebM.'); return false }
    setBusy(`Importing ${videos.length} clip${videos.length === 1 ? '' : 's'}...`)
    try {
      const imported: Clip[] = []
      for (const file of videos) {
        const url = URL.createObjectURL(file)
        const metadata = await videoMetadata(file, url)
        const id = crypto.randomUUID()
        const clip: Clip = {
          id, file, url, name: file.name, ...metadata, captions: [], origin, settings: { ...(defaultSettings) },
          segments: [{ id: crypto.randomUUID(), start: 0, end: metadata.duration, enabled: true }], updatedAt: Date.now(),
        }
        const stored = { ...clip } as Partial<Clip>
        delete stored.url
        await saveClip(stored as StoredClip)
        imported.push(clip)
      }
      setClips((current) => [...imported, ...current])
      setActiveId(imported[0].id)
      setLastImport(imported.map(clip=>clip.id))
      onFirst?.(imported[0])
      if (!stayInBuild) setView('studio')
      setNotice(`${imported.length} clip${imported.length === 1 ? '' : 's'} saved in this browser.`)
      void warmEngine().catch(() => undefined)
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The video could not be imported.')
      return false
    } finally { setBusy('') }
  }, [])

  const applySegments = useCallback((id: string, segments: Segment[]) => {
    const clip = clips.find((item) => item.id === id)
    if (!clip) return
    setHistory((current) => ({
      ...current,
      [id]: { past: [...(current[id]?.past ?? []), clip.segments].slice(-40), future: [] },
    }))
    updateClip(id, { segments })
  }, [clips, updateClip])

  const autoEdit = useCallback(async (clip: Clip) => {
    setBusy(`Finding dead air in ${clip.name}...`)
    setProgress(0)
    setError('')
    try {
      const result=await detectSilence(clip.file,clip.settings,clip.duration)
      applySegments(clip.id,result.segments)
      setNotice(result.silenceCount
        ? `${result.silenceCount} silent section${result.silenceCount === 1 ? '' : 's'} cut · ${formatTime(result.removed)} removed.`
        : 'No pauses matched these settings. Lower the minimum pause or raise the sound threshold.')
      return result
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Dead-air detection failed. Try an MP4 with an audio track.')
      throw reason
    } finally { setBusy('') }
  }, [applySegments])

  const transcribeOnly = useCallback(async (clip: Clip) => {
    if (speechJob.current) return
    const controller = new AbortController()
    speechJob.current = controller
    setBusy(`Transcribing ${clip.name}...`); setProgress(0); setError(''); setNotice('')
    try {
      const analysis = await transcribeMedia(clip.file, (value, label) => { setProgress(value); setBusy(`${label} ${clip.name}`) }, controller.signal)
      controller.signal.throwIfAborted()
      updateClip(clip.id, { analysis, captions: makeCaptions(analysis.words) })
      setNotice(`${analysis.words.length} words timed. Every caption is editable.`)
    } catch (reason) {
      if (controller.signal.aborted) setNotice('Cancelled. Your draft is unchanged.')
      else setError(reason instanceof Error ? reason.message : 'Speech transcription failed.')
    }
    finally { speechJob.current = null; setBusy(''); setProgress(0) }
  }, [updateClip])

  const smartEdit = useCallback(async (clip: Clip) => {
    if (speechJob.current) throw new Error('An edit is already running.')
    const controller = new AbortController()
    speechJob.current = controller
    setBusy(`Analysing ${clip.name}...`); setProgress(0); setError(''); setNotice('')
    try {
      const analysis = await transcribeMedia(clip.file, (value, label) => { setProgress(value); setBusy(`${label} ${clip.name}`) }, controller.signal)
      controller.signal.throwIfAborted()
      setBusy(`Cutting silence, fillers and repeated takes in ${clip.name}...`)
      const silence = await detectSilence(clip.file, clip.settings, clip.duration)
      controller.signal.throwIfAborted()
      const segments = applyAnalysisCuts(silence.segments, analysis)
      updateClip(clip.id, { analysis, captions: makeCaptions(analysis.words) })
      applySegments(clip.id, segments)
      setNotice(`Smart edit saved: ${silence.silenceCount} pauses and ${analysis.retakes.length} retake suggestion${analysis.retakes.length === 1 ? '' : 's'}. Review the timeline.`)
    } catch (reason) {
      if (controller.signal.aborted) setNotice('Cancelled. Your draft is unchanged.')
      else setError(reason instanceof Error ? reason.message : 'Smart editing failed.')
      throw reason
    }
    finally { speechJob.current = null; setBusy(''); setProgress(0) }
  }, [applySegments, updateClip])

  const exportClip = useCallback(async (clip: Clip) => {
    if(exportController.current)return
    const controller=new AbortController();exportController.current=controller
    setStudioExport({})
    setBusy(`Exporting ${clip.name}...`)
    setProgress(0)
    setError('')
    try {
      const editedCaptions=captionsAfterTranscriptCuts(clip.captions, clip.analysis?.words ?? [], clip.segments.filter(isTranscriptCut))
      const blob = await renderVideo({
        file: clip.file, segments: clip.segments, speed: clip.speed,
        captions: editedCaptions,
        signal:controller.signal, onProgress: (value,eta) => {setProgress(value);setStudioExport({percent:Math.floor(value*100),eta})},
      })
      controller.signal.throwIfAborted();setStudioExport({percent:99,finishing:true})
      const name=clip.name.replace(/\.[^.]+$/, '')+'-pitchcut.mp4'
      const previous = exports[clip.id]?.url
      if (previous) URL.revokeObjectURL(previous)
      setExports((current) => ({
        ...current,
        [clip.id]: { blob, url: URL.createObjectURL(blob), name: `${clip.name.replace(/\.[^.]+$/, '')}-pitchcut.mp4` },
      }))
      if(await archiveFinished(blob,name,'Studio')){
        setNotice('Export complete. Saved under Library â†’ Finished videos.')
      }else setError('The MP4 is ready, but this device could not save it to Library. Download it before closing.')
      sendAppNotification('Your PitchCut video is ready', `${clip.name} has finished exporting.`)
    } catch (reason) {
      setError(controller.signal.aborted?'Export cancelled. Your clip is unchanged.':reason instanceof Error ? reason.message : 'Export failed. Your original clip is unchanged.')
    } finally { exportController.current=null;setStudioExport(null);setBusy(''); setProgress(0) }
  }, [exports, archiveFinished])

  const batchEdit = async () => {
    let completed = 0
    for (const clip of clips) {
      try { await smartEdit(clip); completed++ } catch { break }
    }
    if (completed === clips.length) setNotice(`Batch complete: ${completed} clips have their own captions and reversible smart cuts.`)
  }

  const backupProjects = async () => {
    setBusy('Packaging projects and original footage...'); setError('')
    try { await downloadProjectBackup(clips); setNotice('Backup downloaded with project edits and original media.') }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Backup failed.') }
    finally { setBusy('') }
  }

  const restoreProjects = async (file?: File) => {
    if (!file) return
    setBusy('Restoring backup...'); setError('')
    try {
      const restored = await readProjectBackup(file)
      if (restored.clone) {
        const current = await readCloneDraft()
        if ((current?.ownClips.length || current?.reference) && !window.confirm('Restore the Clone draft from this backup and replace the current Clone draft on this device?')) return
        await saveCloneDraft(restored.clone)
      }
      for (const clip of restored.clips) await saveClip(clip)
      const withUrls = restored.clips.map((clip) => ({ ...clip, url: URL.createObjectURL(clip.file) }))
      setClips((current) => [...withUrls, ...current]); if (withUrls[0]) setActiveId(withUrls[0].id); setView(!withUrls.length && restored.clone ? 'clone' : 'studio')
      setNotice(`${withUrls.length} project${withUrls.length === 1 ? '' : 's'} restored.${restored.clone ? ' Clone draft restored too.' : ''}`)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Backup restore failed.') }
    finally { setBusy('') }
  }

  const removeClip = (id: string) => {
    const clip = clips.find((item) => item.id === id)
    if (!clip || !window.confirm(`Remove "${clip.name}â€ from this browser? This does not delete your original file.`)) return
    void deleteStoredClip(id)
    URL.revokeObjectURL(clip.url)
    setClips((current) => current.filter((item) => item.id !== id))
    if (activeId === id) setActiveId(null)
  }

  const navigate = (next: View) => { if (next === 'reel') setReelVisited(true); if(next==='library'){setLibraryStart('originals')}; setView(next); setError('') }
  const openMontageForCaptions=async (blob:Blob,label:string,close:()=>void) => {
    const added: Clip[] = []
    const time = new Date().toISOString().replace(/[:.]/g, '-')
    if (!await importFiles([new File([blob], label+' '+time+'.mp4',{type:'video/mp4'})],clip=>added.push(clip),'montage-draft') || !added[0]) throw new Error('Could not open the montage in Studio. You can still download it.')
    close()
    await transcribeOnly(added[0])
  }

  return (
    <>
    <div className={view === 'reel' ? 'app-shell reel-active' : 'app-shell'} inert={locked || combineOpen || autoBuildOpen || shortsOpen}>
      <aside className="side-nav">
        <button className="brand" disabled={reelBusy} onClick={() => navigate('studio')} aria-label="PitchCut studio">
          <span className="brand-mark"><Scissors size={20} strokeWidth={2.6} /></span>
          <span>PITCHCUT<span className="brand-dot">.</span></span>
        </button>
        <nav aria-label="Main navigation">
          {views.map(({ id, label, icon: Icon }) => (
            <button key={id} className={view === id ? 'nav-item active' : 'nav-item'} disabled={reelBusy} onClick={() => navigate(id)}>
              <Icon size={19} /><span>{label}</span>{id === 'library' && clips.length > 0 && <b>{clips.length}</b>}
            </button>
          ))}
        </nav>
        <div className="side-tools"><button className={needRefresh ? 'nav-item update-ready' : 'nav-item'} data-testid="side-check-update" disabled={reelBusy} onClick={() => void checkForUpdate()}><RefreshCw size={18} /><span>{needRefresh ? 'Install update' : 'Update'}</span></button><button className="nav-item" disabled={reelBusy} onClick={() => setSettingsOpen(true)}><Settings2 size={18} /><span>Settings & lock</span></button></div>
        <div className="privacy-note"><Check size={16} /><span>Your footage stays<br />on this device.</span></div>
      </aside>

      <header className="mobile-header">
        <button className="brand" disabled={reelBusy} onClick={() => navigate('studio')}><span className="brand-mark"><Scissors size={18} /></span>PITCHCUT<span className="brand-dot">.</span></button>
        <div className="mobile-tools"><button className="icon-button" disabled={reelBusy} onClick={() => setSettingsOpen(true)} aria-label="Settings and screen lock"><Settings2 size={19} /></button></div>
      </header>

      <main className="main-content">
        {loading && <div className="status-message working" aria-live="polite"><LoaderCircle className="spin" size={19} /><span>Restoring your saved clips...</span></div>}
        {view === 'studio' && (
          <Studio
            active={active} clips={clips} busy={busy} progress={progress} error={error} notice={notice}
            exportState={active ? exports[active.id] ?? null : null}
            history={active ? history[active.id] : undefined}
            fileRef={fileRef} videoRef={videoRef} onFilmWithScript={() => setScriptCameraOpen(true)} onCombine={() => setCombineOpen(true)} onAutoBuild={() => setAutoBuildOpen(true)}
            onImport={importFiles} onAutoEdit={autoEdit} onExport={exportClip} onBatch={batchEdit}
            onSmartEdit={smartEdit} onTranscribe={transcribeOnly}
            onCancelSpeech={speechJob.current ? () => speechJob.current?.abort() : undefined}
            onSelect={setActiveId} onUpdate={(id,patch)=>{
              updateClip(id,patch)
            }} onSegments={applySegments}
            onHistory={(direction) => {
              if (!active) return
              const record = history[active.id]
              const source = direction === 'undo' ? record?.past : record?.future
              if (!source?.length) return
              const segments = source[source.length - 1]
              setHistory((current) => {
                const item = current[active.id]
                return { ...current, [active.id]: {
                  past: direction === 'undo' ? item.past.slice(0, -1) : [...item.past, active.segments],
                  future: direction === 'redo' ? item.future.slice(0, -1) : [...item.future, active.segments],
                } }
              })
              updateClip(active.id, { segments })
            }}
          />
        )}
        {view === 'build' && <div className="pc-workspace pc-build-workspace">
          <section className="page-heading pc-workspace-heading">
            <div><p className="overline">MULTI-CLIP WORKSPACE</p><h1>Build</h1><p>Order takes, join clips or find shorts in one long video.</p></div>
            <div className="heading-actions"><button type="button" className="button primary" disabled={!!busy || loading} onClick={() => fileRef.current?.click()}><Upload size={18} />Add clips</button></div>
          </section>
          <p className="pc-build-status" role="status"><span aria-hidden="true"/>{busy || (clips.length < 2 ? 'Auto Build and Combine use two or more clips. Long Video to Shorts uses one.' : 'Choose up to 10 clips for Auto Build or Combine. For Shorts, choose one video.')}</p>
          {error && <div className="status-message error" role="alert"><CircleAlert size={19} /><span>{error}</span></div>}
          <div className="pc-build-tools">
            <InstagramDownloader disabled={!!busy || loading || reelBusy} onImport={file=>importFiles([file])} />
            <section className="pc-build-card" aria-labelledby="auto-build-tool">
              <div className="pc-build-card-heading"><span className="pc-workspace-symbol"><Sparkles size={20} aria-hidden="true"/></span><div><h2 id="auto-build-tool">Auto Build</h2><p>Find the hook, demo and call to action, then review the suggested order.</p></div></div>
              <button type="button" className="button secondary" disabled={!!busy || loading || clips.length < 2} onClick={() => setAutoBuildOpen(true)}><Sparkles size={17} />Open Auto Build</button>
            </section>
            <section className="pc-build-card" aria-labelledby="long-shorts-tool">
              <div className="pc-build-card-heading"><span className="pc-workspace-symbol"><Film size={20} aria-hidden="true"/></span><div><h2 id="long-shorts-tool">Long Video to Shorts</h2><p>Find moments for TikTok, Reels or YouTube Shorts. Review and export vertical MP4s.</p></div></div>
              <button type="button" className="button secondary" disabled={!!busy || loading || reelBusy} onClick={()=>setShortsOpen(true)}><ArrowRight size={17}/>Open Long Video to Shorts</button>
            </section>
            <section className="pc-build-card" aria-labelledby="combine-build-tool">
              <div className="pc-build-card-heading"><span className="pc-workspace-symbol"><Film size={20} aria-hidden="true"/></span><div><h2 id="combine-build-tool">Combine clips</h2><p>Pick the order, trim quiet gaps, and join clips with optional fades.</p></div></div>
              <button type="button" className="button secondary" disabled={!!busy || loading || clips.length < 2} onClick={() => setCombineOpen(true)}><ArrowRight size={17} />Open Combine clips</button>
            </section>
          </div>
        </div>}
        {reelVisited && <div hidden={view !== 'reel'}><ReelEditor cleanedSource={cleanedToEdit} onCleanedHandled={clearCleanedToEdit} openProject={reelToOpen} onProjectHandled={clearReelToOpen} visible={view==='reel'} onFinished={archiveFinished} onBusy={setReelBusy} onBack={() => navigate('studio')} blocked={!!busy || locked || combineOpen || autoBuildOpen || shortsOpen} /></div>}
        {view === 'clone' && <CloneStudio onFinished={archiveFinished} />}
        {view === 'library' && <Library onOpenReel={openSavedReel} reelBusy={reelBusy} startSection={libraryStart} clips={clips} finished={finishedVideos} finishedReadError={finishedReadError} onDeleteFinished={removeFinished} busy={busy} onOpen={(id) => { setActiveId(id); setView('studio') }} onDelete={removeClip} onImport={() => fileRef.current?.click()} onBackup={backupProjects} onRestore={restoreProjects} />}
        {view === 'products' && <Socials products={products} setProducts={setProducts} onFinished={()=>{setLibraryStart('finished');setError('');setView('library')}} />}
        {view === 'library' && error && <div className="status-message error" role="alert"><CircleAlert size={19} /><span>{error}</span></div>}
      </main>

      <nav className="bottom-nav" aria-label="Mobile navigation">
        {views.map(({ id, label, icon: Icon }) => <button key={id} className={view === id ? 'active' : ''} disabled={reelBusy} onClick={() => navigate(id)} aria-current={view === id ? 'page' : undefined}><Icon size={20} /><span>{label}</span></button>)}
      </nav>
      <input ref={fileRef} className="visually-hidden" type="file" accept="video/*,.mov,.m4v" multiple onChange={(event) => { if (event.target.files) void importFiles(event.target.files, undefined, 'imported', view === 'build'); event.target.value = '' }} />
      <CameraRecorder open={scriptCameraOpen} onClose={() => setScriptCameraOpen(false)} onFile={async (file) => { if (!await importFiles([file])) throw new Error('Could not import the recording.') }} />
      <AppSettings open={settingsOpen} onClose={() => setSettingsOpen(false)} onCheckUpdate={checkForUpdate} updateMessage={updateMessage} onLockNow={() => { setSettingsOpen(false); setLocked(true) }} />
    </div>
    {combineOpen && !locked && <CombineStudio clips={clips} initial={lastImport.length>=2?lastImport:[]} close={closeCombine} onFinished={archiveFinished} onCaptionDraft={blob=>openMontageForCaptions(blob,'PitchCut combined',closeCombine)} />}
    {shortsOpen && !locked && <LongShorts close={()=>setShortsOpen(false)} onFinished={archiveFinished} />}
    {autoBuildOpen && !locked && <AutoBuild clips={clips} initial={lastImport} close={closeAutoBuild} onFinished={archiveFinished} onCaptionDraft={blob=>openMontageForCaptions(blob,'PitchCut Auto Build',closeAutoBuild)} />}
    {studioExport&&!locked&&<VideoTransfer label={studioExport.finishing?'Finishing your video...':'Exporting Studio video...'} percent={studioExport.percent} eta={studioExport.eta} onCancel={studioExport.finishing?undefined:()=>exportController.current?.abort()}/>}
    {locked && <LockScreen onUnlock={() => setLocked(false)} />}
    </>
  )
}

type StudioProps = {
  active: Clip | null; clips: Clip[]; busy: string; progress: number; error: string; notice: string
  exportState: ExportState; history?: { past: Segment[][]; future: Segment[][] }
  fileRef: React.RefObject<HTMLInputElement | null>; videoRef: React.RefObject<HTMLVideoElement | null>
  onImport: (files: FileList | File[]) => Promise<boolean>; onAutoEdit: (clip: Clip) => Promise<unknown>
  onExport: (clip: Clip) => Promise<void>; onBatch: () => Promise<void>; onSelect: (id: string) => void
  onSmartEdit: (clip: Clip) => Promise<void>; onTranscribe: (clip: Clip) => Promise<void>
  onCancelSpeech?: () => void
  onFilmWithScript: () => void
  onCombine: () => void
  onAutoBuild: () => void
  onUpdate: (id: string, patch: Partial<Clip>) => void; onSegments: (id: string, segments: Segment[]) => void
  onHistory: (direction: 'undo' | 'redo') => void
}

function Studio(props: StudioProps) {
  const { active, busy, progress, error, notice, exportState, videoRef } = props
  const [dragging, setDragging] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const enabled = active?.segments.filter((segment) => segment.enabled) ?? []
  const speed = safePlaybackSpeed(active?.speed)
  const previewSpeed = exportState ? 1 : speed

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = previewSpeed
  }, [videoRef, active?.url, exportState?.url, previewSpeed])

  const skipRemoved = () => {
    const video = videoRef.current
    if (!video || !active || exportState) return
    const segment = active.segments.find((item) => item.enabled && video.currentTime >= item.start && video.currentTime < item.end)
    if (!segment) {
      const next = active.segments.find((item) => item.enabled && item.start > video.currentTime)
      if (next) video.currentTime = next.start
      else video.pause()
    }
  }

  return <div className="pc-workspace pc-studio-workspace">
    <section className="page-heading pc-workspace-heading">
      <div><p className="overline">CREATOR WORKSPACE</p><h1>Film it. Keep the good bits.</h1><p>Cut the pauses, add your message, export. No watermark.</p></div>
      <div className="heading-actions">
        <button className="button primary" onClick={() => props.fileRef.current?.click()} disabled={!!busy}><Upload size={18} />Add clips</button>
        {props.clips.length>=2 && <button type="button" className="button secondary" disabled={!!busy} onClick={props.onCombine}>Combine clips</button>}
        <button className="text-button film-with-script" onClick={props.onFilmWithScript} disabled={!!busy}>Film with script</button>
      </div>
    </section>

    {props.clips.length>=2 && <section className="batch-strip pc-auto-entry pc-workspace-shortcut" aria-label="Auto Build">
      <div><h2>Start with takes in any order</h2><p>Find the hook, demo and calls to action.</p></div>
      <button type="button" className="button secondary" disabled={!!busy} onClick={props.onAutoBuild}><Sparkles size={17}/>Auto Build</button>
    </section>}
    {!active ? <div
      className={dragging ? 'drop-zone dragging' : 'drop-zone'}
      onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => { event.preventDefault(); setDragging(false); void props.onImport(event.dataTransfer.files) }}
    >
      <button type="button" className="drop-icon" aria-label="Add clips" disabled={!!busy} onClick={() => props.fileRef.current?.click()}><ArrowDownToLine size={28} aria-hidden="true" /></button>
      <h2>Drop your talking-head clips here</h2>
      <p>MP4, MOV or WebM · multiple files supported · processed on your device</p>
      <button className="button primary" onClick={() => props.fileRef.current?.click()}>Choose video files<ArrowRight size={18} /></button>
      <span className="drop-note"><Check size={14} />Original files are never changed</span>
    </div> : <div className="editor-grid">
      <section className="preview-panel">
        <div className="panel-bar"><div><span className="live-dot" />{exportState ? 'FINISHED EXPORT' : 'SOURCE PREVIEW'}</div><span>{active.width} × {active.height}</span></div>
        <div className="video-stage">
          <video
            key={exportState?.url ?? active.url} ref={videoRef} src={exportState?.url ?? active.url} controls playsInline
            onTimeUpdate={skipRemoved} onLoadedMetadata={(event) => { event.currentTarget.playbackRate = previewSpeed }} data-testid="video-preview"
          />
        </div>
        <div className="clip-heading"><div><h2>{active.name}</h2><p>{formatTime(totalDuration(active.segments) / speed)} after cuts <span>·</span> {formatTime(active.duration)} original</p></div><button className="button ghost" onClick={() => props.fileRef.current?.click()}><Plus size={17} />Add clips</button></div>
        {exportState && <div className="export-complete" data-testid="export-complete"><div className="success-icon"><Check size={22} /></div><div><strong>Your finished video is ready</strong><span>MP4 · H.264 · up to 1080px wide · no watermark</span></div><VideoDownload className="button primary" href={exportState.url} download={exportState.name} data-testid="download-export"><ArrowDownToLine size={18} />Download</VideoDownload></div>}
      </section>

      <aside className="edit-panel">
        <div className="edit-panel-head"><div><p className="overline">QUICK EDIT</p><h2>Clean it up</h2></div><Sparkles size={22} /></div>
        <button className="button primary full" onClick={() => void props.onAutoEdit(active)} disabled={!!busy} data-testid="auto-edit"><Scissors size={18} />Cut dead air</button>
        <button className="text-button pc-workspace-disclosure" onClick={() => setShowSettings(!showSettings)} aria-expanded={showSettings} aria-controls="studio-detection-settings">Detection settings<ChevronRight size={15} className={showSettings ? 'rotated' : ''} /></button>
        {showSettings && <div className="settings-block" id="studio-detection-settings">
          <label>Silence threshold <output>{active.settings.threshold} dB</output><input type="range" min="-60" max="-20" step="1" value={active.settings.threshold} onChange={(e) => props.onUpdate(active.id, { settings: { ...active.settings, threshold: Number(e.target.value) } })} /></label>
          <label>Minimum pause <output>{active.settings.minimum.toFixed(2)} s</output><input type="range" min="0.2" max="2" step="0.05" value={active.settings.minimum} onChange={(e) => props.onUpdate(active.id, { settings: { ...active.settings, minimum: Number(e.target.value) } })} /></label>
          <label>Keep around speech <output>{active.settings.padding.toFixed(2)} s</output><input type="range" min="0" max="0.3" step="0.01" value={active.settings.padding} onChange={(e) => props.onUpdate(active.id, { settings: { ...active.settings, padding: Number(e.target.value) } })} /></label>
        </div>}
        <div className="divider" />
        <div className="tool-row"><button className="button secondary" onClick={() => { const time = videoRef.current?.currentTime ?? 0; props.onSegments(active.id, splitSegments(active.segments, time)) }} disabled={!!busy}><Scissors size={16} />Split at playhead</button></div>
        <label className="studio-speed">Clip speed <select value={speed} disabled={!!busy} onChange={(event) => props.onUpdate(active.id, { speed: safePlaybackSpeed(Number(event.target.value)) })}>
          {studioSpeeds.map((rate) => <option key={rate} value={rate}>{rate}x{rate === 1 ? ' (normal)' : ''}</option>)}
        </select></label>
        <div className="history-row"><button className="icon-button" aria-label="Undo" disabled={!props.history?.past.length || !!busy} onClick={() => props.onHistory('undo')}><Undo2 size={18} /></button><button className="icon-button" aria-label="Redo" disabled={!props.history?.future.length || !!busy} onClick={() => props.onHistory('redo')}><Redo2 size={18} /></button><button className="text-button" onClick={() => props.onSegments(active.id, [{ id: crypto.randomUUID(), start: 0, end: active.duration, enabled: true }])}><RotateCcw size={15} />Reset cuts</button></div>
        <div className="divider" />
        <SmartEditor active={active} busy={busy} onUpdate={props.onUpdate} onTranscribe={props.onTranscribe} onSmartEdit={props.onSmartEdit} onSegments={props.onSegments} />
        <button className="button export-button full" onClick={() => void props.onExport(active)} disabled={!!busy || !enabled.length} data-testid="export-video"><ArrowDownToLine size={18} />Export finished video</button>
        <p className="export-note">First export may take a moment while the video engine loads.</p>
      </aside>

      <section className="timeline-panel">
        <div className="timeline-head"><div><h3>Timeline</h3><p>Tap a cut to remove or restore it</p></div><div className="timeline-total"><Clock3 size={15} />{formatTime(totalDuration(active.segments) / speed)}</div></div>
        <div className="timeline" data-testid="timeline">
          {active.segments.map((segment) => <button
            key={segment.id} className={segment.enabled ? 'segment enabled' : 'segment removed'} disabled={!!busy}
            style={{ flexGrow: Math.max(0.1, segment.end - segment.start) }}
            onClick={() => props.onSegments(active.id, active.segments.map((item) => item.id === segment.id ? { ...item, enabled: !item.enabled } : item))}
            title={`${formatTime(segment.start)}-${formatTime(segment.end)} · ${segment.enabled ? 'Click to remove' : 'Click to restore'}`}
          ><span>{formatTime(segment.start)}</span><b>{segment.label ?? (segment.enabled ? formatTime(segment.end - segment.start) : 'CUT')}</b></button>)}
        </div>
      </section>
    </div>}

    {(busy || error || notice) && <div className="status-stack" aria-live="polite">
      {busy && <div className="status-message working"><LoaderCircle className="spin" size={19} /><div><strong>{busy}</strong>{(busy.startsWith('Exporting') || busy.includes('speech') || busy.includes('Transcrib') || busy.includes('Analys') || busy.startsWith('Extracting')) && <div className="progress-track"><span style={{ width: `${Math.round(progress * 100)}%` }} /></div>}{props.onCancelSpeech && <button type="button" className="text-button" onClick={props.onCancelSpeech}>Cancel analysis</button>}</div></div>}
      {error && <div className="status-message error"><CircleAlert size={19} /><span>{error}</span></div>}
      {notice && !error && <div className="status-message success"><Check size={19} /><span>{notice}</span></div>}
    </div>}

    {props.clips.length > 1 && <section className="batch-strip"><div><p className="overline">REAL BATCH EDITING</p><h2>{props.clips.length} clips in this session</h2><p>Transcribe every clip, add editable captions, and apply its own silence, filler and retake cuts. Every cut stays reversible.</p></div><button className="button secondary" data-testid="batch-edit" disabled={!!busy} onClick={() => void props.onBatch()}><Sparkles size={17} />Smart edit all</button></section>}
  </div>
}

function Library({onOpenReel,reelBusy,startSection, clips, finished, finishedReadError, onDeleteFinished, busy, onOpen, onDelete, onImport, onBackup, onRestore }: {onOpenReel:(id:string)=>void;reelBusy:boolean; startSection:'originals'|'finished'; clips: Clip[]; finished: FinishedVideo[]; finishedReadError:boolean; onDeleteFinished:(video:FinishedVideo)=>void; busy: string; onOpen: (id: string) => void; onDelete: (id: string) => void; onImport: () => void; onBackup: () => Promise<void>; onRestore: (file?: File) => Promise<void> }) {
  const backupRef = useRef<HTMLInputElement>(null)
  const [hasClone, setHasClone] = useState(false)
  const [section,setSection]=useState<'originals'|'finished'|null>(startSection)
  useEffect(() => { let live = true; void readCloneDraft().then(draft => {
    if (live) setHasClone(Boolean(draft && (draft.reference || draft.ownClips.length)))
  }).catch(() => undefined); return () => { live = false } }, [])
  return <><section className="page-heading"><div><p className="overline">YOUR FOOTAGE</p><h1>Clip library</h1><p>Projects auto-save in this browser. Downloaded videos stay on your device. Editable projects are stored in this browser.</p></div><button className="button primary" onClick={onImport}><Plus size={18} />Add clips</button></section>
    <details className="pc-library-backup pc-library-panel" open>
      <summary className="pc-library-toggle"><span><FolderOpen size={19} aria-hidden="true"/>Project backup</span><ChevronDown className="pc-library-chevron" size={18} aria-hidden="true"/></summary>
    <div className="backup-bar"><div><strong>Project auto-save is on</strong><span>Backup covers Studio clips, captions, cuts and your current Clone draft. Saved Reel projects aren?t included. Download finished videos separately.</span></div><div className="heading-actions"><button className="button secondary" data-testid="backup-projects" disabled={(!clips.length && !hasClone) || !!busy} onClick={() => void onBackup()}><ArrowDownToLine size={17} />Download backup</button><button className="button secondary" data-testid="restore-projects" disabled={!!busy} onClick={() => backupRef.current?.click()}><Upload size={17} />Restore backup</button></div><input ref={backupRef} data-testid="restore-input" className="visually-hidden" type="file" accept=".zip,application/zip" onChange={(event) => { void onRestore(event.target.files?.[0]); event.target.value = '' }} /></div>
    </details>
    <div className="pc-library-sections" aria-label="Library sections">
      <div className="pc-library-panel">
        <h2 className="pc-library-title" aria-label="Original clips"><button type="button" className="pc-library-toggle" aria-expanded={section==='originals'} aria-controls="pitchcut-library-originals" onClick={()=>setSection(s=>s==='originals'?null:'originals')}><span><FileVideo size={19} aria-hidden="true"/>Original clips ({clips.length})</span><ChevronDown className="pc-library-chevron" size={18} aria-hidden="true"/></button></h2>
        <section id="pitchcut-library-originals" className="pc-library-list" aria-label="Original clips" hidden={section!=='originals'}>
         {section==='originals'&&<><p>The videos you brought in and any working drafts. Edit them without changing the original video file.</p>
    {!clips.length ? <Empty icon={FileVideo} title="No clips yet" text="Import a video in Studio and it will appear here." action="Open Studio" onClick={onImport} /> : <div className="library-grid">{clips.map((clip) => <article className="library-card" key={clip.id}><div className="library-thumb"><video src={clip.url} muted preload="metadata" /><span>{formatTime(clip.duration)}</span></div><div className="library-info"><p className="pc-media-badge">{clip.origin==='montage-draft'?'Working draft':'Original clip'}</p><h2>{clip.name}</h2><p>{clip.segments.length} timeline section{clip.segments.length === 1 ? '' : 's'} · Editable draft</p><div><button className="button secondary" onClick={() => onOpen(clip.id)}>Open editor<ArrowRight size={16} /></button><button className="icon-button danger" aria-label={`Remove ${clip.name}`} onClick={() => onDelete(clip.id)}><Trash2 size={17} /></button></div></div></article>)}</div>}         </>}
        </section>
      </div>
      <div className="pc-library-panel">
        <h2 className="pc-library-title" aria-label="Finished videos"><button type="button" className="pc-library-toggle" aria-expanded={section==='finished'} aria-controls="pitchcut-library-finished" onClick={()=>setSection(s=>s==='finished'?null:'finished')}><span><Film size={19} aria-hidden="true"/>Finished videos ({finished.length})</span><ChevronDown className="pc-library-chevron" size={18} aria-hidden="true"/></button></h2>
        <section id="pitchcut-library-finished" className="pc-library-list" aria-label="Finished videos" hidden={section!=='finished'}>
          {section==='finished'&&<>
            <p>Playable MP4s produced in PitchCut. These are separate from your original clips.</p>
            {finishedReadError&&<p role="alert">Could not read all finished videos saved here. Your original clips are unchanged.</p>}
            <FinishedVideoGroups finished={finished} onDelete={onDeleteFinished}/>
          </>}
        </section>
      </div>
      <ReelArchives onOpen={onOpenReel} disabled={reelBusy||!!busy}/>
    </div>
  </>
}

function FinishedVideoGroups({finished,onDelete}:{finished:FinishedVideo[];onDelete:(video:FinishedVideo)=>void}){
  const groups=new Map<FinishedVideo['kind'],FinishedVideo[]>()
  for(const video of finished){
    const videos=groups.get(video.kind)
    if(videos)videos.push(video)
    else groups.set(video.kind,[video])
  }
  const [selectedKinds,setOpenKinds]=useState<Set<FinishedVideo['kind']>|null>(null)
  const openKinds=selectedKinds??new Set([...groups.keys()].slice(0,1))
  if(!groups.size)return <FinishedMedia videos={finished} onDelete={onDelete}/>
  return <div className="pc-library-groups">
    {[...groups.entries()].map(([kind,videos])=>{
      const open=openKinds.has(kind)
      const id='pitchcut-library-'+kind.toLowerCase().replace(/\s+/g,'-')
      return <div key={kind} className="pc-library-panel pc-library-group">
        <h3 className="pc-library-title"><button type="button" className="pc-library-toggle" aria-expanded={open} aria-controls={id} onClick={()=>setOpenKinds(current=>{const next=new Set(current??openKinds);if(next.has(kind))next.delete(kind);else next.add(kind);return next})}><span>{kind} ({videos.length})</span><ChevronDown className="pc-library-chevron" size={16} aria-hidden="true"/></button></h3>
        <div id={id} className="pc-library-group-content" hidden={!open}>{open&&<FinishedMedia videos={videos} onDelete={onDelete}/>}</div>
      </div>
    })}
  </div>
}

type CatalogueProps={products:Product[];setProducts:React.Dispatch<React.SetStateAction<Product[]>>}
const socialDestinations=[
 {id:'instagram',name:'Instagram',icon:Instagram,label:'Open Instagram',url:'https://www.instagram.com/'},
 {id:'tiktok',name:'TikTok',icon:Film,note:'Personal content, separate from TikTok Shop.',label:'Open TikTok upload',url:'https://www.tiktok.com/tiktokstudio/upload'},
 {id:'youtube',name:'YouTube',icon:Youtube,note:'Upload Shorts or longer videos in YouTube Studio.',label:'Open YouTube Studio',url:'https://studio.youtube.com/'},
 {id:'x',name:'X',icon:Share2,note:'The direct connection is not enabled.',label:'Open X composer',url:'https://x.com/compose/post'},
 {id:'facebook',name:'Facebook',icon:Facebook,note:'Your linked profile may receive Instagram Reels through Instagram sharing settings.',label:'Open Facebook',url:'https://www.facebook.com/'},
 {id:'threads',name:'Threads',icon:Link2,note:'Your linked profile may receive the Reel through Instagram. A direct connection is not enabled.',label:'Open Threads',url:'https://www.threads.com/'},
] as const
function Socials({products,setProducts,onFinished}:CatalogueProps&{onFinished:()=>void}){
 const [caption,setCaption]=useState('')
 const [copyStatus,setCopyStatus]=useState('')
 return <><section className="page-heading"><div><p className="overline">PUBLISHING WORKSPACE</p><h1>Socials</h1><p>Download your finished video and post it yourself. Nothing posts from PitchCut.</p></div></section>
 <div className="social-sections">
 <section className="social-section" aria-label="Open Buffer"><div className="social-content"><h2>Post with Buffer</h2><p>Download your finished video, then open Buffer to post it yourself. PitchCut does not connect to your Buffer account.</p><div className="heading-actions"><button type="button" className="button secondary" onClick={()=>onFinished()}>Get finished video</button><a className="button primary" href="https://publish.buffer.com" target="_blank" rel="noopener noreferrer">Open Buffer</a></div><label>Caption and hashtags<textarea value={caption} onChange={e=>{setCaption(e.target.value);setCopyStatus('')}}/></label><button type="button" className="button secondary" disabled={!caption.trim()} onClick={async()=>{try{await navigator.clipboard.writeText(caption);setCopyStatus('Caption copied.')}catch{setCopyStatus('Select and copy the caption from the text box.')}}}>Copy caption</button>{copyStatus&&<p role="status">{copyStatus}</p>}</div></section>
 {socialDestinations.map(d=><details className="social-section" key={d.id}>
  <summary><d.icon size={22}/><div><strong>{d.name}</strong><small>{d.id==='facebook'||d.id==='threads'?'Cross-share only; not directly connected':'Not connected; manual upload'}</small></div><ChevronDown size={19} className="social-chevron"/></summary>
  <div className="social-content"><p>{'note' in d?d.note:''}</p>
   <div className="heading-actions">
   {<button type="button" className="button primary" onClick={()=>onFinished()}><FolderOpen size={17}/>Get finished video</button>}
   <a className="button secondary" href={d.url} target="_blank" rel="noopener noreferrer"><ArrowRight size={17}/>{d.label}</a>
   </div></div>
 </details>)}
 <section className="social-section" aria-label="TikTok Shop"><div className="social-content"><h2>TikTok Shop</h2><p>In development</p></div></section><Products products={products} setProducts={setProducts}/>
 </div></>
}
function Products({ products, setProducts }: { products: Product[]; setProducts: React.Dispatch<React.SetStateAction<Product[]>> }) {
  const [form, setForm] = useState({ name: '', url: '', price: '', commission: '', notes: '' })
  const [error, setError] = useState('')
  const [showForm, setShowForm] = useState(false)
  const csvRef = useRef<HTMLInputElement>(null)
  const add = (event: React.FormEvent) => {
    event.preventDefault(); setError('')
    try {
      const url = new URL(form.url)
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error()
      setProducts((current) => [{ ...form, url: url.toString(), id: crypto.randomUUID(), createdAt: Date.now() }, ...current])
      setForm({ name: '', url: '', price: '', commission: '', notes: '' }); setShowForm(false)
    } catch { setError('Enter a valid product name and full https:// product link.') }
  }
  return <><section className="page-heading"><div><p className="overline">SAVED PRODUCTS</p><h2>Product catalogue</h2><p>Keep your own product links, commission notes and posting angles together.</p></div><div className="heading-actions"><button className="button secondary" onClick={() => csvRef.current?.click()}><Import size={17} />Import CSV</button><button className="button primary" onClick={() => setShowForm(!showForm)}><Plus size={18} />Add product</button></div></section>
    <div className="integration-note"><CircleAlert size={18} /><p><strong>Your catalogue, not live TikTok trends.</strong> TikTok Shop discovery needs approved API access. Import your own CSV or add product links here; PitchCut never invents prices or commissions.</p></div>
    {showForm && <form className="product-form" onSubmit={add}><div className="form-grid"><label>Product name<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Vitamin C serum" /></label><label>Product URL<input required type="url" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://www.tiktok.com/shop/..." /></label><label>Price (your reference)<input value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} placeholder="Â£19.99" /></label><label>Commission (your reference)<input value={form.commission} onChange={(e) => setForm({ ...form, commission: e.target.value })} placeholder="15%" /></label></div><label>Content notes<textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Main benefit, demonstration idea, disclosure notes..." /></label>{error && <p className="form-error">{error}</p>}<div className="form-actions"><button type="button" className="button ghost" onClick={() => setShowForm(false)}>Cancel</button><button className="button primary" type="submit"><Check size={17} />Save product</button></div></form>}
    {!products.length ? <Empty icon={Package} title="Build your product shortlist" text="Add products manually or import a CSV with name, url, price, commission and notes columns." action="Add your first product" onClick={() => setShowForm(true)} /> : <div className="product-list">{products.map((product) => <article key={product.id} className="product-row"><div className="product-symbol"><Package size={21} /></div><div className="product-main"><h2>{product.name}</h2><a href={product.url} target="_blank" rel="noreferrer">Open product link<Link2 size={14} /></a>{product.notes && <p>{product.notes}</p>}</div><div className="product-metrics"><span>{product.price || 'Price not set'}</span><strong>{product.commission || ' - '}</strong></div><button className="icon-button danger" aria-label={`Delete ${product.name}`} onClick={() => { if (window.confirm(`Delete ${product.name} from this browser?`)) setProducts((current) => current.filter((item) => item.id !== product.id)) }}><Trash2 size={17} /></button></article>)}</div>}
    <input ref={csvRef} type="file" accept=".csv,text/csv" className="visually-hidden" onChange={async (event) => {
      const file = event.target.files?.[0]; event.target.value = ''; if (!file) return
      try { const parsed = parseProductCsv(await file.text()); setProducts((current) => [...parsed.map((item) => ({ ...item, id: crypto.randomUUID(), createdAt: Date.now() })), ...current]); setError('') } catch (reason) { setError(reason instanceof Error ? reason.message : 'CSV import failed.') }
    }} />
    {error && !showForm && <p className="form-error standalone-error">{error}</p>}
  </>
}

export function Planner({ clips, products, posts, setPosts, exports }: { clips: Clip[]; products: Product[]; posts: ScheduledPost[]; setPosts: React.Dispatch<React.SetStateAction<ScheduledPost[]>>; exports: Record<string, ExportState> }) {
  const [form, setForm] = useState({ clipName: clips[0]?.name ?? '', productId: products[0]?.id ?? '', title: '', caption: '', date: '', time: '' })
  const [error, setError] = useState('')
  const [hooks, setHooks] = useState<string[]>([])
  const product = products.find((item) => item.id === form.productId)
  const generate = () => {
    const subject = product?.name || form.title.trim()
    if (!subject) { setError('Add a product or video topic first, then create hooks.'); return }
    setHooks([`I didn't expect ${subject} to do this...`, `Before you buy ${subject}, watch this.`, `3 things nobody tells you about ${subject}`]); setError('')
  }
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!form.clipName || !form.date || !form.time) { setError('Choose a clip, date and time.'); return }
    const when = new Date(`${form.date}T${form.time}:00`)
    if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) { setError('Choose a future date and time.'); return }
    const newPost: ScheduledPost = { ...form, id: crypto.randomUUID(), status: clips.some((clip) => clip.name === form.clipName && exports[clip.id]) ? 'exported' : 'planned' }
    setPosts((current) => [newPost, ...current].sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)))
    setForm((current) => ({ ...current, title: '', caption: '', date: '', time: '' })); setError('')
  }
  return <><section className="page-heading"><div><p className="overline">POSTING PLANNER</p><h1>Plan the post. Keep the control.</h1><p>Write your hook, attach a product reference and add a reminder to your calendar.</p></div></section>
    <div className="integration-note"><CircleAlert size={18} /><p><strong>No pretend auto-posting.</strong> This planner creates a real calendar event for manual TikTok posting. Automatic product-tagged publishing will only be enabled after TikTok approves and authorises the integration.</p></div>
    <div className="planner-grid"><form className="planner-form" onSubmit={submit}><h2>New posting reminder</h2><label>Finished clip<select value={form.clipName} onChange={(e) => setForm({ ...form, clipName: e.target.value })} required><option value="">Choose a clip</option>{clips.map((clip) => <option key={clip.id} value={clip.name}>{clip.name}{exports[clip.id] ? ' · exported' : ''}</option>)}</select></label><label>Product reference<select value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })}><option value="">No product attached</option>{products.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Video topic<input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="What is this video about?" /></label><button type="button" className="button secondary full" onClick={generate}><Sparkles size={17} />Create title hooks</button>{hooks.length > 0 && <div className="hook-list">{hooks.map((hook) => <button type="button" key={hook} onClick={() => setForm({ ...form, title: hook })}>{hook}<ArrowLeft size={15} /></button>)}</div>}<label>Post caption<textarea value={form.caption} onChange={(e) => setForm({ ...form, caption: e.target.value })} placeholder="Caption, hashtags and affiliate disclosure..." /></label><div className="form-grid"><label>Date<input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required /></label><label>Time<input type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} required /></label></div>{error && <p className="form-error">{error}</p>}<button className="button primary full" type="submit"><CalendarDays size={18} />Add to planner</button></form>
      <section className="schedule-list"><h2>Upcoming</h2>{!posts.length ? <div className="schedule-empty"><CalendarDays size={25} /><p>Your planned posts will appear here.</p></div> : posts.map((post) => { const linked = products.find((item) => item.id === post.productId); const ics = calendarFile(post, linked); const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); return <article className="post-row" key={post.id}><div className="date-tile"><b>{new Date(`${post.date}T12:00`).toLocaleDateString('en-GB', { day: '2-digit' })}</b><span>{new Date(`${post.date}T12:00`).toLocaleDateString('en-GB', { month: 'short' })}</span></div><div><h3>{post.title || post.clipName}</h3><p>{post.time} · {post.clipName}</p>{linked && <span className="tag">{linked.name}</span>}</div><a className="icon-button" href={url} download={`pitchcut-${post.date}-${post.time.replace(':', '')}.ics`} aria-label="Download calendar reminder" onClick={() => window.setTimeout(() => URL.revokeObjectURL(url), 1000)}><ArrowDownToLine size={18} /></a><button className="icon-button danger" aria-label="Delete planned post" onClick={() => { if (window.confirm('Delete this posting reminder?')) setPosts((current) => current.filter((item) => item.id !== post.id)) }}><Trash2 size={16} /></button></article>})}</section></div>
  </>
}

function Empty({ icon: Icon, title, text, action, onClick }: { icon: typeof Film; title: string; text: string; action: string; onClick: () => void }) {
  return <div className="empty-state"><Icon size={30} /><h2>{title}</h2><p>{text}</p><button className="button secondary" onClick={onClick}>{action}<ArrowRight size={17} /></button></div>
}

async function videoMetadata(file: File, url: string): Promise<{ duration: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    const timer = window.setTimeout(() => { cleanup(); reject(new Error(`Could not read ${file.name}. Try a standard MP4 or WebM file.`)) }, 15000)
    const cleanup = () => { window.clearTimeout(timer); video.removeAttribute('src'); video.load() }
    video.preload = 'metadata'; video.muted = true
    video.onloadedmetadata = () => {
      if (!Number.isFinite(video.duration) || video.duration <= 0) { cleanup(); reject(new Error(`${file.name} has no readable duration.`)); return }
      const result = { duration: video.duration, width: video.videoWidth, height: video.videoHeight }
      cleanup(); resolve(result)
    }
    video.onerror = () => { cleanup(); reject(new Error(`This browser cannot decode ${file.name}. H.264 MP4 is the most compatible format.`)) }
    video.src = url
  })
}

