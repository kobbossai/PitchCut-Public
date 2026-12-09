// Pinned MediaPipe assets are served by PitchCut, not by external hosts.
// Downloads are code/model assets only. Overlay pixels stay on-device.
const runtime = new URL(import.meta.env.BASE_URL + 'assets/', document.baseURI).href
const modelAssetPath = runtime + 'pitchcut-cutout-v1.tflite'
export const personMaskMaxDuration = 60
const fps = 20
const longEdge = 192

export type PersonMask = { bytes: Uint8Array<ArrayBuffer>; width: number; height: number; fps: number }
type ConfidenceMask = { width: number; height: number; getAsFloat32Array(): Float32Array }
type Segmenter = {
  segmentForVideo(frame: HTMLCanvasElement, timestamp: number, callback: (result: { confidenceMasks?: ConfidenceMask[] }) => void): void
  close(): void
}
type Vision = {
  FilesetResolver: { forVisionTasks(base: string): Promise<unknown> }
  ImageSegmenter: { createFromOptions(files: unknown, options: unknown): Promise<Segmenter> }
}

function bounded<T>(pending: Promise<T>, timeout: number, message: string, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => done(() => reject(signal?.reason ?? new DOMException('Cancelled', 'AbortError')))
    const timer = setTimeout(() => done(() => reject(new Error(message))), timeout)
    const done = (cb: () => void) => { clearTimeout(timer); signal?.removeEventListener('abort', stop); cb() }
    if (signal?.aborted) stop()
    else signal?.addEventListener('abort', stop, { once: true })
    // Always observe the underlying promise, even if already aborted.
    pending.then(value => done(() => resolve(value)), reason => done(() => reject(reason)))
  })
}

async function createSegmenter(signal?: AbortSignal) {
  let abandoned = false
  const pending = (async () => {
    const url = runtime + 'pitchcut-cutout-v1.js'
    const vision = await import(/* @vite-ignore */ url) as Vision
    const files = await vision.FilesetResolver.forVisionTasks(runtime.slice(0,-1))
    const segmenter = await vision.ImageSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath, delegate: 'CPU' },
      runningMode: 'VIDEO',
      outputCategoryMask: false,
      outputConfidenceMasks: true,
    })
    if (abandoned) segmenter.close()
    return segmenter
  })()
  try {
    return await bounded(pending, 90_000, 'Cutout could not load its engine. Check your connection and try again.', signal)
  } catch (error) {
    abandoned = true
    if (signal?.aborted) throw error
    throw new Error('Cutout could not load its engine. Check your connection and try again.', { cause: error })
  }
}

function awaitVideo(video: HTMLVideoElement, event: 'loadeddata' | 'seeked', start: () => void, signal?: AbortSignal, target?: number) {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer)
      clearInterval(poll)
      video.removeEventListener(event, check)
      video.removeEventListener('error', fail)
      signal?.removeEventListener('abort', abort)
    }
    const ok = () => { cleanup(); resolve() }
    const fail = () => { cleanup(); reject(new Error('This overlay could not be decoded. Try an MP4 recorded on your phone.' + (video.error ? ' (' + video.error.code + (video.error.message ? ': ' + video.error.message : '') + ')' : ''))) }
    const abort = () => { cleanup(); reject(signal?.reason ?? new DOMException('Cancelled', 'AbortError')) }
    const ready = () => video.readyState >= 2 && !video.seeking &&
      (target === undefined || Math.abs(video.currentTime - target) < .012)
    // Some media stacks advance decode state without delivering each DOM event.
    // Don't advance until the requested frame actually has data.
    const check = () => { if (ready()) ok() }
    const poll = setInterval(check, 60)
    const timer = setTimeout(fail, 12_000)
    if (signal?.aborted) { abort(); return }
    video.addEventListener(event, check)
    video.addEventListener('error', fail, { once: true })
    signal?.addEventListener('abort', abort, { once: true })
    try { start(); check() } catch { fail() }
  })
}

/** Make raw single-channel opacity frames: 0 = transparent, 255 = foreground. */
export async function buildPersonMask(
  videoBlob: Blob,
  duration: number,
  progress?: (fraction: number) => void,
  signal?: AbortSignal,
  onStage?: (stage: 'reading' | 'loading' | 'processing') => void,
  onPreview?: (available:PersonMask) => void,
): Promise<PersonMask> {
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('The overlay has no playable video.')
  if (duration > personMaskMaxDuration) throw new Error('Background removal supports up to 60 seconds of overlay at a time.')
  signal?.throwIfAborted()
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  const url = URL.createObjectURL(videoBlob)
  const input = document.createElement('canvas')
  const seekController=new AbortController()
  const abortSeek=()=>seekController.abort(signal?.reason)
  signal?.addEventListener('abort',abortSeek,{once:true})
  let segmenter: Segmenter | undefined
  try {
    onStage?.('reading')
    await awaitVideo(video, 'loadeddata', () => { video.src = url; video.load() }, signal)
    const { videoWidth, videoHeight } = video
    if (!videoWidth || !videoHeight) throw new Error('The overlay has no playable video.')
    const scale = longEdge / Math.max(videoWidth, videoHeight)
    const width = Math.max(2, Math.round(videoWidth * scale / 2) * 2)
    const height = Math.max(2, Math.round(videoHeight * scale / 2) * 2)
    input.width = width
    input.height = height
    const context = input.getContext('2d')
    if (!context) throw new Error('This browser cannot prepare video frames for background removal.')
    // A second, aspect-preserving view helps reject shelf edges that a
    // stretched portrait can mistake for foreground. No second model download.
    const portrait = height > width * 1.2
    const framed = portrait ? document.createElement('canvas') : null
    if (framed) { framed.width = 256; framed.height = 256 }
    const frameContext = framed?.getContext('2d') ?? null
    const framedWidth = Math.round(256 * width / height)
    const left = Math.floor((256 - framedWidth) / 2)
    progress?.(0)
    onStage?.('loading')
    segmenter = await createSegmenter(signal)
    onStage?.('processing')
    const frames = Math.ceil(Math.min(duration, Number.isFinite(video.duration) ? video.duration : duration) * fps)
    const pixels = width * height
    const bytes = new Uint8Array(frames * pixels)
    const refined = framed ? new Uint8Array(pixels) : null
    let previousHasPerson = false
    let detectedFrames = 0
    let previewStarted = false
    let lastPreviewAt = 0
    let pendingSeek:Promise<void>|null=null
    const seek=(seconds:number)=>{
      const pending=awaitVideo(video,'seeked',()=>{video.currentTime=seconds},seekController.signal,seconds)
      // Observe early failures while the previous frame's inference is running;
      // the actual rejection is rethrown when the main loop awaits this seek.
      void pending.catch(()=>undefined)
      return pending
    }
    for (let frame = 0; frame < frames; frame++) {
      signal?.throwIfAborted()
      const secs=frame/fps
      if(pendingSeek)await pendingSeek
      else if(Math.abs(video.currentTime-secs)>=.001)await seek(secs)
      context.drawImage(video,0,0,width,height)
      // The current frame is already copied to a canvas. Decode the next
      // exact timestamp while inference reads that unchanged canvas.
      pendingSeek=frame+1<frames?seek((frame+1)/fps):null
      const offset = frame * pixels
      const sample = (canvas: HTMLCanvasElement, at: number, output: Uint8Array, start: number, fromX: number, contentW: number) => {
        let opaque = 0
        let gotMask = false
        segmenter!.segmentForVideo(canvas, at, ({ confidenceMasks }) => {
          const mask = confidenceMasks?.[1] ?? confidenceMasks?.[0]
          if (!mask) return
          gotMask = true
          const values = mask.getAsFloat32Array()
          const xScale = mask.width / canvas.width
          for (let y = 0; y < height; y++) {
            const my = Math.max(0, (y + .5) * mask.height / height - .5)
            const y0 = Math.floor(my), y1 = Math.min(mask.height - 1, y0 + 1), fy = my - y0
            for (let x = 0; x < width; x++) {
              const mx = Math.max(0, (fromX + (x + .5) * contentW / width) * xScale - .5)
              const x0 = Math.floor(mx), x1 = Math.min(mask.width - 1, x0 + 1), fx = mx - x0
              const top = values[y0 * mask.width + x0] * (1 - fx) + values[y0 * mask.width + x1] * fx
              const bottom = values[y1 * mask.width + x0] * (1 - fx) + values[y1 * mask.width + x1] * fx
              const confidence = top * (1 - fy) + bottom * fy
              const alpha = Math.min(1, Math.max(0, (confidence - .22) / .54))
              const next = Math.round(alpha * alpha * (3 - 2 * alpha) * 255)
              output[start + y * width + x] = next
              if (next > 175) opaque++
            }
          }
        })
        return gotMask ? opaque : -1
      }
      let detected = sample(input, secs * 1000, bytes, offset, 0, width)
      if (detected < 0) throw new Error('The model did not return a usable person cutout.')
      if (framed && frameContext && refined && detected > pixels * .008) {
        frameContext.fillStyle = '#000'
        frameContext.fillRect(0, 0, 256, 256)
        frameContext.drawImage(input, left, 0, framedWidth, 256)
        // Distinct increasing graph times; the same source frame supplies both views.
        const count = sample(framed, secs * 1000 + 1, refined, 0, left, framedWidth)
        if (count >= 0) {
          let retained = 0
          for (let i = 0; i < pixels; i++) if (bytes[offset+i] > 175 && refined[i] > 175) retained++
          // A strong disagreement is safer left to the original mask rather
          // than clipping out a hat, hand or other part of the subject.
          if (retained >= detected * .90) {
            for (let i = 0; i < pixels; i++) bytes[offset+i] = Math.min(bytes[offset+i], refined[i])
            detected = retained
          }
        }
      }
      const hasPerson = detected >= pixels * 0.008
      if (hasPerson) detectedFrames++
      if (hasPerson && previousHasPerson) {
        // Smooth small edge changes without leaving a trail on faster motion.
        for (let p = offset; p < offset + pixels; p++) {
          const previous = bytes[p - pixels]
          if (Math.abs(bytes[p] - previous) < 80) bytes[p] = Math.round(bytes[p] * .8 + previous * .2)
        }
      }
      previousHasPerson = hasPerson
      progress?.((frame + 1) / frames)
      // Share only computed frames; the export always waits for the full mask.
      const now=performance.now()
      if(onPreview&&detectedFrames&&frame+1<frames&&(!previewStarted||now-lastPreviewAt>=330)){
        previewStarted=true;lastPreviewAt=now
        onPreview({bytes:bytes.subarray(0,offset+pixels),width,height,fps})
        await new Promise<void>(resolve=>setTimeout(resolve,0))
      }
      if (frame % 4 === 3) await new Promise<void>(resolve => setTimeout(resolve, 0))
    }
    if (!detectedFrames) throw new Error('No clear person was detected. Try a closer, well-lit shot.')
    return { bytes, width, height, fps }
  } finally {
    seekController.abort()
    signal?.removeEventListener('abort',abortSeek)
    segmenter?.close()
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
    input.width = 0
    input.height = 0
  }
}
