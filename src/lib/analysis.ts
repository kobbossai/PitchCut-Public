import { groupSpeechWords, speechCaptionText } from './caption-words'
import { getEngine, type Caption, type Segment } from './video'
import type { SpeechReply, SpeechChunk, SpeechRequest } from './speech-wire'

export type SpeechWord = { text: string; start: number; end: number }
export type RetakeSuggestion = {
  id: string; text: string; similarity: number; keepStart: number; keepEnd: number
  removeStart: number; removeEnd: number; recommended: 'Earlier' | 'Later'
}
export type SpeechAnalysis = { words: SpeechWord[]; transcript: string; retakes: RetakeSuggestion[] }

let worker: Worker | undefined
let activeJob = false

function runSpeech(
  audio: Float32Array,
  onProgress: (value: number, label: string) => void,
  signal?: AbortSignal,
): Promise<Extract<SpeechReply, { type: 'done' }>['chunks']> {
  if (signal?.aborted) return Promise.reject(new DOMException('Speech analysis cancelled.', 'AbortError'))
  if (activeJob) return Promise.reject(new Error('Another speech analysis is already running.'))
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID()
    const current = worker ?? new Worker(new URL('./speech-worker.ts', import.meta.url), { type: 'module' })
    worker = current
    activeJob = true
    let finished = false
    let idle: ReturnType<typeof setTimeout> | undefined
    let total: ReturnType<typeof setTimeout> | undefined
    const resetIdle = (stage: 'download' | 'inference') => {
      clearTimeout(idle)
      idle = setTimeout(() => {
        fail(new Error(stage === 'download'
          ? 'The speech-model download stalled. Check your connection and try again, or use Cut dead air.'
          : 'Speech analysis timed out. Try a shorter clip, or use Cut dead air.'))
      }, stage === 'download' ? 45_000 : 60_000)
    }
    const clean = () => {
      if (finished) return false
      finished = true
      activeJob = false
      clearTimeout(idle)
      clearTimeout(total)
      current.removeEventListener('message', message)
      current.removeEventListener('error', crash)
      current.removeEventListener('messageerror', crash)
      signal?.removeEventListener('abort', abort)
      return true
    }
    const fail = (error: Error) => {
      if (!clean()) return
      current.terminate()
      if (worker === current) worker = undefined
      reject(error)
    }
    const crash = () => fail(new Error('The speech engine stopped. Try again, or use Cut dead air without captions.'))
    const abort = () => fail(new DOMException('Speech analysis cancelled.', 'AbortError'))
    const message = ({ data }: MessageEvent<SpeechReply>) => {
      if (data.id !== id) return
      if (data.type === 'progress') {
        resetIdle(data.stage)
        onProgress(data.progress, data.label)
      } else if (data.type === 'error') {
        fail(new Error(data.message))
      } else if (clean()) resolve(data.chunks)
    }
    current.addEventListener('message', message)
    current.addEventListener('error', crash)
    current.addEventListener('messageerror', crash)
    signal?.addEventListener('abort', abort, { once: true })
    resetIdle('download')
    total = setTimeout(() => fail(new Error('Speech analysis took too long. Try a shorter clip, or use Cut dead air.')), 180_000)
    const request: SpeechRequest = { id, audio: audio.buffer as ArrayBuffer, runtimeBase: new URL('ort/', document.baseURI).href }
    try { current.postMessage(request, [request.audio]) } catch { crash() }
  })
}

async function audioSamples(file: File) {
  const ffmpeg = await getEngine()
  const input = `speech-${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '-')}`
  const output = `${input}.f32`
  await ffmpeg.writeFile(input, new Uint8Array(await file.arrayBuffer()))
  try {
    const code = await ffmpeg.exec(['-i', input, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', output], 45_000)
    if (code !== 0) throw new Error('Could not extract this clip’s audio. Try a shorter MP4 with sound.')
    const data = await ffmpeg.readFile(output)
    if (typeof data === 'string') throw new Error('Audio extraction failed.')
    const bytes = new Uint8Array(data.byteLength)
    bytes.set(data)
    return new Float32Array(bytes.buffer)
  } finally {
    await Promise.all([ffmpeg.deleteFile(input), ffmpeg.deleteFile(output)].map((promise) => promise.catch(() => undefined)))
  }
}

export async function transcribeMedia(
  file: File,
  onProgress: (value: number, label: string) => void = () => undefined,
  signal?: AbortSignal,
): Promise<SpeechAnalysis> {
  onProgress(0.04, 'Extracting audio…')
  return transcribeSamples(await audioSamples(file), onProgress, signal)
}

export async function transcribeSamples(
  audio: Float32Array,
  onProgress: (value: number, label: string) => void = () => undefined,
  signal?: AbortSignal,
): Promise<SpeechAnalysis> {
  if (signal?.aborted) throw new DOMException('Speech analysis cancelled.', 'AbortError')
  if (!audio.length) throw new Error('No audio was found in this clip.')
  onProgress(0.12, 'Starting the speech engine…')
  const chunks = await runSpeech(audio, onProgress, signal)
  const words: SpeechWord[] = []
  const transcripts: string[] = []
  for (const chunk of chunks) {
    words.push(...normaliseChunks(chunk.words)
      .filter(word => word.start < chunk.duration)
      .map(word => ({ ...word, start: word.start + chunk.offset, end: Math.min(word.end, chunk.duration) + chunk.offset })))
    if (chunk.text.trim()) transcripts.push(chunk.text.trim())
  }
  if (!words.length) throw new Error('No clear speech was found. Try a recording with clearer dialogue.')
  onProgress(1, 'Speech analysis complete.')
  return { words, transcript: transcripts.join(' ') || words.map((word) => word.text).join(' '), retakes: findRetakes(words) }
}

function normaliseChunks(chunks: SpeechChunk[]): SpeechWord[] {
  const words: SpeechWord[] = []
  for (const chunk of chunks) {
    const pieces = chunk.text.trim().split(/\s+/).filter(Boolean)
    if (!pieces.length) continue
    const rawStart = Math.max(0, Number(chunk.timestamp[0]) || 0)
    const previousEnd = words.at(-1)?.end ?? rawStart
    const start = Number.isFinite(rawStart) ? Math.max(previousEnd, rawStart) : previousEnd
    const nextEnd = chunk.timestamp[1]
    const end = Number.isFinite(nextEnd) ? Math.max(start + 0.04, nextEnd!) : start + pieces.length * 0.32
    const step = (end - start) / pieces.length
    pieces.forEach((text, index) => words.push({ text, start: start + index * step, end: start + (index + 1) * step }))
  }
  return words
}

export function makeCaptions(words: SpeechWord[]): Caption[] {
  return groupSpeechWords(words).map((items) => ({
    id: crypto.randomUUID(), text: speechCaptionText(items),
    start: items[0].start, end: items.at(-1)!.end, timing: 'source',
    wordStarts: items.flatMap((word,i)=>i>0&&/^[,.!?;:]+$/.test(word.text)?[]:[word.start]),
  }))
}

const fillers = new Set(['um', 'uh', 'umm', 'uhm', 'erm', 'er', 'ah'])
const normalWord = (word: string) => word.toLowerCase().replace(/[^a-z0-9']/g, '')

export function fillerRanges(words: SpeechWord[]) {
  return words.filter((word) => fillers.has(normalWord(word.text))).map((word) => ({ start: Math.max(0, word.start - 0.025), end: word.end + 0.025, kind: 'filler' as const }))
}

type Phrase = { words: SpeechWord[]; start: number; end: number; tokens: string[] }
function phrases(words: SpeechWord[]): Phrase[] {
  const result: Phrase[] = []
  let current: SpeechWord[] = []
  for (const word of words) {
    const previous = current.at(-1)
    if (current.length && (/[.!?]$/.test(previous!.text) || word.start - previous!.end > 0.4 || current.length >= 18 || word.start - current[0].start > 7)) {
      result.push(toPhrase(current)); current = []
    }
    current.push(word)
  }
  if (current.length) result.push(toPhrase(current))
  return result.filter((phrase) => phrase.tokens.length >= 3)
}
function toPhrase(words: SpeechWord[]): Phrase {
  return { words, start: words[0].start, end: words.at(-1)!.end, tokens: words.map((word) => normalWord(word.text)).filter((word) => word && !fillers.has(word)) }
}
function similarity(a: string[], b: string[]) {
  const counts = new Map<string, number>()
  a.forEach((token) => counts.set(token, (counts.get(token) ?? 0) + 1))
  let matches = 0
  b.forEach((token) => { const count = counts.get(token) ?? 0; if (count) { matches++; counts.set(token, count - 1) } })
  return matches / Math.max(a.length, b.length, 1)
}

export function findRetakes(words: SpeechWord[]): RetakeSuggestion[] {
  const items = phrases(words)
  const groups: RetakeSuggestion[] = []
  for (let i = 0; i < items.length; i++) {
    let best: { index: number; score: number } | null = null
    for (let j = i + 1; j < Math.min(items.length, i + 4); j++) {
      const score = similarity(items[i].tokens, items[j].tokens)
      if (score >= 0.7 && (!best || score > best.score)) best = { index: j, score }
    }
    if (!best) continue
    const earlier = items[i]
    const later = items[best.index]
    const earlierRate = earlier.tokens.length / Math.max(0.1, earlier.end - earlier.start)
    const laterRate = later.tokens.length / Math.max(0.1, later.end - later.start)
    // Prefer a steady conversational pace; use the later take when scores are close.
    const earlierScore = -Math.abs(earlierRate - 2.7)
    const laterScore = -Math.abs(laterRate - 2.7) + 0.12
    const keepEarlier = earlierScore > laterScore
    const keep = keepEarlier ? earlier : later
    const remove = keepEarlier ? later : earlier
    groups.push({
      id: crypto.randomUUID(), text: keep.words.map((word) => word.text).join(' '), similarity: best.score,
      keepStart: keep.start, keepEnd: keep.end, removeStart: remove.start, removeEnd: remove.end,
      recommended: keepEarlier ? 'Earlier' : 'Later',
    })
    i = best.index
  }
  return groups
}

export function applyAnalysisCuts(segments: Segment[], analysis: SpeechAnalysis) {
  let result = segments
  result = applyRanges(result, fillerRanges(analysis.words), 'filler')
  result = applyRanges(result, analysis.retakes.map((take) => ({ start: take.removeStart, end: take.removeEnd, kind: 'retake' as const })), 'retake')
  return result
}

function applyRanges(segments: Segment[], ranges: Array<{ start: number; end: number; kind: 'filler' | 'retake' }>, kind: 'filler' | 'retake'): Segment[] {
  return segments.flatMap((segment) => {
    if (!segment.enabled) return [segment]
    const overlapping = ranges.filter((range) => range.kind === kind && range.start < segment.end && range.end > segment.start).sort((a, b) => a.start - b.start)
    if (!overlapping.length) return [segment]
    const result: Segment[] = []
    let cursor = segment.start
    for (const range of overlapping) {
      const start = Math.max(cursor, range.start)
      const end = Math.min(segment.end, range.end)
      if (start - cursor > 0.02) result.push({ ...segment, id: crypto.randomUUID(), start: cursor, end: start })
      if (end - start > 0.02) result.push({ ...segment, id: crypto.randomUUID(), start, end, enabled: false, kind, label: kind === 'filler' ? 'FILLER' : 'RETAKE' })
      cursor = Math.max(cursor, end)
    }
    if (segment.end - cursor > 0.02) result.push({ ...segment, id: crypto.randomUUID(), start: cursor, end: segment.end })
    return result.length ? result : [segment]
  })
}

export type ReferenceStructure = { hook: number; ending: number; note: string; transcript: string }
export function identifyReferenceStructure(analysis: SpeechAnalysis, duration: number): ReferenceStructure {
  const words = analysis.words
  const hookLimit = Math.min(8, Math.max(2, duration * 0.2))
  const hookWord = words.find((word, index) => word.start >= 1.5 && word.start <= hookLimit && index > 0 && word.start - words[index - 1].end > 0.25)
    ?? words.find((word) => word.start >= Math.min(3, hookLimit)) ?? words[0]
  const hook = Math.max(0.2, Math.min(duration * 0.45, hookWord.start))
  const cta = /\b(link|buy|shop|cart|comment|follow|yours|today|tap|check)\b/i
  const endingWord = words.find((word, index) => word.start > duration * 0.55 && cta.test(word.text) && (index === 0 || word.start - words[index - 1].end > 0.15))
    ?? [...words].reverse().find((word) => cta.test(word.text) && word.start > hook + 0.5)
  const ending = endingWord ? Math.max(0.5, duration - endingWord.start) : Math.min(3, duration * 0.15)
  return {
    hook, ending: Math.min(ending, Math.max(0.2, duration - hook - 0.2)), transcript: analysis.transcript,
    note: endingWord ? 'Transcript-assisted: opening boundary and a likely call-to-action ending found. Review both before drafting.' : 'Transcript-assisted opening found; no clear call to action, so the ending uses a short editable timing guide.',
  }
}

// Long Shorts only: preserve pauses in the source instead of trusting
// interpolated word timing across the recognizer's fixed windows.
export async function transcribeHighlightMedia(
  file:File, onProgress:(value:number,label:string)=>void, signal:AbortSignal
):Promise<SpeechAnalysis>{
  onProgress(.02,'Extracting audio')
  const audio=await audioSamples(file)
  signal.throwIfAborted()
  const rate=16000, frame=640, minimumGap=1.8*rate, padding=.3*rate
  const threshold=.009
  const regions:Array<[number,number]>=[]
  let from=-1, lastVoice=-1
  for(let i=0;i<audio.length;i+=frame){
    let energy=0
    const end=Math.min(i+frame,audio.length)
    for(let j=i;j<end;j++)energy+=audio[j]*audio[j]
    if(energy/(end-i)>threshold*threshold){
      if(from<0)from=i
      else if(i-lastVoice>=minimumGap){
        regions.push([Math.max(0,from-padding),Math.min(audio.length,lastVoice+padding)])
        from=i
      }
      lastVoice=end
    }
  }
  if(from>=0)regions.push([Math.max(0,from-padding),Math.min(audio.length,lastVoice+padding)])
  const useful=regions.filter(([a,b])=>b-a>=rate*.8)
  if(!useful.length)throw new Error('No clear speech was found.')
  const words:SpeechWord[]=[],transcripts:string[]=[]
  const units=useful.reduce((n,[a,b])=>n+b-a,0)
  let completed=0
  for(const [a,b] of useful){
    signal.throwIfAborted()
    const chunks=await runSpeech(audio.slice(a,b),(p,label)=>onProgress(.06+.93*(completed+p*(b-a))/units,label),signal)
    for(const chunk of chunks){
      words.push(...normaliseChunks(chunk.words)
        .filter(word=>word.start<chunk.duration)
        .map(word=>({...word,start:word.start+chunk.offset+a/rate,end:Math.min(word.end,chunk.duration)+chunk.offset+a/rate})))
      if(chunk.text.trim())transcripts.push(chunk.text.trim())
    }
    completed+=b-a
  }
  onProgress(1,'Speech analysis complete')
  return {words,transcript:transcripts.join(' '),retakes:[]}
}
