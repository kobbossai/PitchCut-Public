import {reelCaptionAss} from './reel-karaoke'
import type {ReelCaptionLook} from './reel-text-style'
import { FFmpeg } from '@ffmpeg/ffmpeg'
import { fetchFile, toBlobURL } from '@ffmpeg/util'
import { captionOverlayFilter, prepareCaptionOverlays, silenceRanges } from './export-rules'

const engineBase = new URL(location.protocol==='pitchcut:'?'desktop-codecs/ffmpeg-core':'assets/web-ffmpeg-core',document.baseURI).href

export type Segment = { id: string; start: number; end: number; enabled: boolean; deadAir?: true; kind?: 'silence' | 'filler' | 'retake' | 'manual'; label?: string }
export type Caption = { id: string; start: number; end: number; text: string; timing?: 'source' | 'output'; wordStarts?:number[] }
export type SilenceSettings = { threshold: number; minimum: number; padding: number }
export type RenderOptions = {
  file: File
  segments: Segment[]
  captions: Caption[]
  speed?: number
  preserveDimensions?: boolean
  reelKaraokeAspect?:number
  reelKaraokeLook?:ReelCaptionLook
  exportFps?: 30 | 60
  onProgress: (value: number, eta?:number) => void
  signal?:AbortSignal
  onLog?: (message: string) => void
}

let enginePromise: Promise<FFmpeg> | null = null
let activeEngine: FFmpeg | null = null

export function stopVideoEngine(engine:FFmpeg) {
  if(activeEngine===engine){activeEngine=null;enginePromise=null}
  engine.terminate()
}

export function trackVideoOutput(duration:number,onProgress:(fraction:number,eta?:number)=>void){
  const began=performance.now()
  let previous=0
  return ({message}:{message:string})=>{
    const match=message.match(/out_time_us=(\d+)/)
    if(!match||duration<=0)return
    const fraction=Math.min(.99,Number(match[1])/1e6/duration)
    if(fraction<=previous)return
    previous=fraction
    const elapsed=(performance.now()-began)/1000,remaining=elapsed*(1-fraction)/fraction
    onProgress(fraction,elapsed>=2&&fraction>=.1&&fraction<.99&&remaining>=1?Math.ceil(remaining):undefined)
  }
}
export const ffmpegProgressFlags=['-nostats','-stats_period','0.4','-progress','pipe:1']
export async function getExportEngine(signal?:AbortSignal){
  if(!signal)return getEngine()
  signal.throwIfAborted()
  let reject:(reason?:unknown)=>void=()=>{}
  const ready=getEngine()
  const abort=()=>reject(signal.reason)
  signal.addEventListener('abort',abort,{once:true})
  try{
    const engine=await Promise.race([ready,new Promise<never>((_,r)=>{reject=r})])
    signal.throwIfAborted()
    return engine
  }finally{signal.removeEventListener('abort',abort)}
}

export function getEngine() {
  if (!enginePromise) {
    enginePromise = (async () => {
      const ffmpeg = new FFmpeg()
      const [coreURL, wasmURL] = await Promise.all([
        toBlobURL(`${engineBase}.js`, 'text/javascript'),
        toBlobURL(`${engineBase}.wasm`, 'application/wasm'),
      ])
      await ffmpeg.load({ coreURL, wasmURL })
      activeEngine=ffmpeg
      return ffmpeg
    })().catch((error) => {
      enginePromise = null
      throw error
    })
  }
  return enginePromise
}

export async function warmEngine() {
  await getEngine()
}

export async function detectSilence(
  file: File,
  settings: SilenceSettings,
  duration: number,
): Promise<{ segments: Segment[]; silenceCount: number; removed: number; log: string }> {
  const ffmpeg = await getEngine()
  const input = safeName(file.name)
  await ffmpeg.writeFile(input, await fetchFile(file))
  const messages: string[] = []
  const listen = ({ message }: { message: string }) => messages.push(message)
  ffmpeg.on('log', listen)
  try {
    const exitCode = await ffmpeg.exec([
      '-i', input,
      '-af', `silencedetect=noise=${settings.threshold}dB:d=${settings.minimum}`,
      '-f', 'null', '-',
    ])
    if (exitCode !== 0) throw new Error('Could not read the audio to find pauses.')
  } finally {
    ffmpeg.off('log', listen)
    await ffmpeg.deleteFile(input).catch(() => undefined)
  }
  const log = messages.join('\n')
  const ranges = silenceRanges(log, duration, settings)
  const segments = subtractRanges(duration, ranges)
  const removed = ranges.reduce((sum, [start, end]) => sum + end - start, 0)
  return { segments, silenceCount: ranges.length, removed, log }
}

function subtractRanges(duration: number, ranges: Array<[number, number]>): Segment[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0])
  const result: Segment[] = []
  let cursor = 0
  sorted.forEach(([start, end], index) => {
    if (start - cursor > 0.04) result.push({ id: `auto-${index}-${cursor}`, start: cursor, end: start, enabled: true })
    result.push({ id: `silence-${index}-${start}`, start, end, enabled: false, kind: 'silence', deadAir: true })
    cursor = Math.max(cursor, end)
  })
  if (duration - cursor > 0.04 || !result.length) {
    result.push({ id: `auto-final-${cursor}`, start: cursor, end: duration, enabled: true })
  }
  return result
}

export const studioSpeeds = [0.5, 0.75, 1, 1.25, 1.5, 2] as const

export function safePlaybackSpeed(value: unknown): number {
  return typeof value === 'number' && studioSpeeds.some((speed) => speed === value) ? value : 1
}

export async function renderVideo({ file, segments, captions, speed, preserveDimensions=false, reelKaraokeAspect, reelKaraokeLook, exportFps, onProgress, onLog, signal }: RenderOptions): Promise<Blob> {
  const rate = safePlaybackSpeed(speed)
  const active = segments.filter((segment) => segment.enabled && segment.end - segment.start > 0.02)
  if (!active.length) throw new Error('Enable at least one timeline segment before exporting.')
  const ffmpeg = await getExportEngine(signal)
  const abort=()=>stopVideoEngine(ffmpeg)
  signal?.addEventListener('abort',abort,{once:true})
  const input = safeName(file.name)
  const runId = crypto.randomUUID()
  const output = `pitchcut-${runId}.mp4`
  const fontFile = `caption-font-${runId}.ttf`
  const captionFiles: string[] = []
  let reelFontDir:string|undefined
  const messages: string[] = []
  const progress=trackVideoOutput(totalDuration(active)/rate,onProgress)
  const log = ({ message }: { message: string }) => { messages.push(message); onLog?.(message) }
  ffmpeg.on('log', progress)
  ffmpeg.on('log', log)
  try {
    await ffmpeg.writeFile(input, await fetchFile(file))
    const filters: string[] = []
    const labels: string[] = []
    active.forEach((segment, index) => {
      filters.push(`[0:v]trim=start=${segment.start.toFixed(3)}:end=${segment.end.toFixed(3)},setpts=(PTS-STARTPTS)/${rate}[v${index}]`)
      filters.push(`[0:a]atrim=start=${segment.start.toFixed(3)}:end=${segment.end.toFixed(3)},asetpts=PTS-STARTPTS,atempo=${rate}[a${index}]`)
      labels.push(`[v${index}][a${index}]`)
    })
    filters.push(`${labels.join('')}concat=n=${active.length}:v=1:a=1[vbase][aout]`)
    const mappedCaptions = captionsForTimeline(captions, active, rate)
    const overlays = prepareCaptionOverlays(mappedCaptions, totalDuration(active) / rate)
    const captionFilters: string[] = []
    if(overlays.length&&reelKaraokeAspect){
      reelFontDir='reel-fonts-'+runId
      await ffmpeg.createDir(reelFontDir)
      const reelFont=reelFontDir+'/Manrope-Variable.ttf',sub='reel-captions-'+runId+'.ass'
      captionFiles.push(reelFont,sub)
      await ffmpeg.writeFile(reelFont,await fetchFile(new URL('fonts/Manrope-Variable.ttf',document.baseURI).toString()))
      await ffmpeg.writeFile(sub,new TextEncoder().encode(reelCaptionAss(mappedCaptions,totalDuration(active)/rate,reelKaraokeAspect,reelKaraokeLook)))
      captionFilters.push('ass='+sub+':fontsdir='+reelFontDir)
    }else if (overlays.length) {

      await ffmpeg.writeFile(fontFile, await fetchFile(new URL('fonts/Manrope-Variable.ttf', document.baseURI).toString()))
      const encoder = new TextEncoder()
      for (const [index, caption] of overlays.entries()) {
        const textFile = `caption-${runId}-${index}.txt`
        captionFiles.push(textFile)
        await ffmpeg.writeFile(textFile, encoder.encode(caption.text))
        captionFilters.push(captionOverlayFilter(fontFile, textFile, caption.start, caption.end))
      }
    }
    const outputFilters=[...captionFilters]
    if(!preserveDimensions)outputFilters.push("scale='min(1080,iw)':-2")
    if(preserveDimensions&&(exportFps===30||exportFps===60))outputFilters.push(`fps=${exportFps}`)
    filters.push(`[vbase]${outputFilters.join(',')||'null'}[vout]`)
    const exitCode = await ffmpeg.exec([...ffmpegProgressFlags,
      '-i', input,
      '-filter_complex', filters.join(';'),
      '-map', '[vout]', '-map', '[aout]',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', preserveDimensions?'18':'23',
      '-c:a', 'aac', '-b:a', preserveDimensions?'192k':'128k',
      '-movflags', '+faststart', output,
    ])
    if (exitCode !== 0) throw new Error('Video export failed.')
    const data = await ffmpeg.readFile(output)
    if (typeof data === 'string') throw new Error('Video export returned an invalid file.')
    const bytes = new Uint8Array(data.byteLength)
    bytes.set(data)
    const blob = new Blob([bytes.buffer], { type: 'video/mp4' })
    if (blob.size < 1000) throw new Error('The exported file is unexpectedly small. Please try different cuts.')
    return blob
  } catch (reason) {
    const detail = messages.filter((message) => /error|failed|cannot|unknown|invalid|no such|could not/i.test(message)).slice(-5).join(' ')
    throw new Error(detail ? `Video export failed: ${detail}` : reason instanceof Error ? reason.message : 'Video export failed.')
  } finally {
    ffmpeg.off('log', progress)
    ffmpeg.off('log', log)
    signal?.removeEventListener('abort',abort)
    if(!signal?.aborted)await Promise.all([input, output, fontFile, ...captionFiles].map((name) => ffmpeg.deleteFile(name).catch(() => undefined)))
    if(reelFontDir)await ffmpeg.deleteDir(reelFontDir).catch(()=>undefined)
  }
}

export function captionsForTimeline(captions: Caption[], segments: Segment[], speed = 1): Caption[] {
  const rate = safePlaybackSpeed(speed)
  let outputCursor = 0
  const mapped: Caption[] = []
  for (const segment of segments) {
    const duration = segment.end - segment.start
    for (const caption of captions) {
      if (caption.timing !== 'source') {
        if (!mapped.some((item) => item.id === caption.id)) mapped.push({ ...caption, start: caption.start / rate, end: caption.end / rate, wordStarts:caption.wordStarts?.map(t=>t/rate) })
        continue
      }
      const overlapStart = Math.max(caption.start, segment.start)
      const overlapEnd = Math.min(caption.end, segment.end)
      if (overlapEnd - overlapStart <= 0.001) continue
      mapped.push({
        ...caption, id: `${caption.id}-${segment.id}`, timing: 'output',
        start: (outputCursor + overlapStart - segment.start) / rate,
        end: (outputCursor + overlapEnd - segment.start) / rate,
        wordStarts:caption.wordStarts?.map(t=>(outputCursor+t-segment.start)/rate),
      })
    }
    outputCursor += duration
  }
  return mapped
}

export function splitSegments(segments: Segment[], time: number): Segment[] {
  return segments.flatMap((segment) => {
    if (!segment.enabled || time <= segment.start + 0.05 || time >= segment.end - 0.05) return [segment]
    return [
      { ...segment, id: crypto.randomUUID(), deadAir: undefined, end: time },
      { ...segment, id: crypto.randomUUID(), deadAir: undefined, start: time },
    ]
  })
}

export function totalDuration(segments: Segment[]) {
  return segments.filter((segment) => segment.enabled).reduce((sum, segment) => sum + segment.end - segment.start, 0)
}

export function formatTime(value: number) {
  if (!Number.isFinite(value)) return '0:00'
  const minutes = Math.floor(value / 60)
  const seconds = Math.floor(value % 60).toString().padStart(2, '0')
  return `${minutes}:${seconds}`
}

function safeName(name: string) {
  const clean = name.replace(/[^a-zA-Z0-9._-]/g, '-')
  return `input-${crypto.randomUUID()}-${clean}`
}


export type DraftSection = {
  id: string
  role: 'Hook' | 'Demo' | 'Ending'
  source: File
  sourceName: string
  start: number
  end: number
}

export async function renderDraft(sections: DraftSection[], onProgress: (value: number,eta?:number) => void, signal?:AbortSignal): Promise<Blob> {
  const usable = sections.filter((section) => section.end - section.start > 0.04)
  if (!usable.length) throw new Error('Add at least one section with your own footage before exporting.')
  const ffmpeg = await getExportEngine(signal)
  const abort=()=>stopVideoEngine(ffmpeg)
  signal?.addEventListener('abort',abort,{once:true})
  const output = `pitchcut-clone-${Date.now()}.mp4`
  const inputNames: string[] = []
  const messages: string[] = []
  const progress=trackVideoOutput(usable.reduce((sum,v)=>sum+v.end-v.start,0),onProgress)
  const log = ({ message }: { message: string }) => messages.push(message)
  ffmpeg.on('log', progress)
  ffmpeg.on('log', log)
  try {
    const uniqueFiles = [...new Map(usable.map((section) => [section.source, section.source])).keys()]
    // The reference is deliberately not an argument: only creator-owned source files enter this renderer.
    for (const [index, file] of uniqueFiles.entries()) {
      const name = `creator-source-${index}.mp4`
      inputNames.push(name)
      await ffmpeg.writeFile(name, await fetchFile(file))
    }
    const args = inputNames.flatMap((name) => ['-i', name])
    const filters: string[] = []
    const labels: string[] = []
    usable.forEach((section, index) => {
      const inputIndex = uniqueFiles.indexOf(section.source)
      filters.push(`[${inputIndex}:v]trim=start=${section.start.toFixed(3)}:end=${section.end.toFixed(3)},setpts=PTS-STARTPTS,scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2:color=0x141613,fps=30,setsar=1[v${index}]`)
      filters.push(`[${inputIndex}:a]atrim=start=${section.start.toFixed(3)}:end=${section.end.toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000[a${index}]`)
      labels.push(`[v${index}][a${index}]`)
    })
    filters.push(`${labels.join('')}concat=n=${usable.length}:v=1:a=1[vout][aout]`)
    await ffmpeg.exec([...ffmpegProgressFlags,
      ...args, '-filter_complex', filters.join(';'), '-map', '[vout]', '-map', '[aout]',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-c:a', 'aac', '-b:a', '128k',
      '-movflags', '+faststart', output,
    ])
    const data = await ffmpeg.readFile(output)
    if (typeof data === 'string') throw new Error('Draft export returned an invalid file.')
    const bytes = new Uint8Array(data.byteLength)
    bytes.set(data)
    const blob = new Blob([bytes.buffer], { type: 'video/mp4' })
    if (blob.size < 1000) throw new Error('The draft export is unexpectedly small.')
    return blob
  } catch (reason) {
    const detail = messages.filter((message) => /error|failed|cannot|unknown|invalid|no such|could not/i.test(message)).slice(-5).join(' ')
    throw new Error(detail ? `Draft export failed: ${detail}` : reason instanceof Error ? reason.message : 'Draft export failed.')
  } finally {
    ffmpeg.off('log', progress)
    ffmpeg.off('log', log)
    signal?.removeEventListener('abort',abort)
    if(!signal?.aborted)await Promise.all([...inputNames, output].map((name) => ffmpeg.deleteFile(name).catch(() => undefined)))
  }
}

