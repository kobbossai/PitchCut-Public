export const defaultSilenceSettings = { threshold: -35, minimum: 0.30, padding: 0.05 }

export function silenceRanges(
  log: string,
  duration: number,
  settings: { minimum: number; padding: number },
): Array<[number, number]> {
  const ranges: Array<[number, number]> = []
  let pending: number | undefined
  const add = (rawStart: number, rawEnd: number) => {
    const start = rawStart <= 0.002 ? 0 : Math.min(duration, rawStart + settings.padding)
    const end = rawEnd >= duration - 0.03 ? duration : Math.max(0, rawEnd - settings.padding)
    if (end - start >= Math.min(0.12, settings.minimum)) ranges.push([start, end])
  }
  for (const event of log.matchAll(/silence_(start|end):\s*(-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)/gi)) {
    const position = Number(event[2])
    if (event[1] === 'start') pending = position
    else if (pending !== undefined) {
      add(pending, position)
      pending = undefined
    }
  }
  if (pending !== undefined) add(pending, duration)
  return ranges
}

export function prepareCaptionOverlays(
  captions: ReadonlyArray<{ text: string; start: number; end: number }>,
  duration: number,
) {
  return captions.flatMap((caption) => {
    if (!caption.text.trim() || !Number.isFinite(caption.start) || !Number.isFinite(caption.end)) return []
    const start = Math.max(0, caption.start)
    const end = Math.min(duration, caption.end)
    return end - start >= 0.002 ? [{ text: caption.text, start, end }] : []
  })
}

export function captionOverlayFilter(fontFile: string, textFile: string, start: number, end: number) {
  return `drawtext=fontfile=${fontFile}:textfile=${textFile}:expansion=none:fontcolor=white:fontsize=h/22:borderw=2:bordercolor=black:x=(w-text_w)/2:y=h*0.78:enable='between(t,${start.toFixed(3)},${end.toFixed(3)})'`
}
