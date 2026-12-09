import type { Segment } from './video'

const wordCutLabel = 'Transcript cut'
const epsilon = 0.0005
export const isTranscriptCut = (segment: Segment) =>
  !segment.enabled && segment.kind === 'manual' && segment.label === wordCutLabel

export function editTranscriptRange(
  segments: Segment[],
  start: number,
  end: number,
  mode: 'cut' | 'restore',
): Segment[] | null {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end - start <= epsilon) return null
  let changed = false
  const result = segments.flatMap((segment) => {
    const eligible = mode === 'cut' ? segment.enabled : isTranscriptCut(segment)
    const from = Math.max(start, segment.start)
    const to = Math.min(end, segment.end)
    if (!eligible || to - from <= epsilon) return [segment]
    const cutStart = from - segment.start <= epsilon ? segment.start : from
    const cutEnd = segment.end - to <= epsilon ? segment.end : to
    const middle = mode === 'cut'
      ? { ...segment, enabled: false, kind: 'manual' as const, label: wordCutLabel }
      : { ...segment, enabled: true, kind: undefined, label: undefined }
    changed = true
    const result: Segment[] = [{ ...middle, id: crypto.randomUUID(), start: cutStart, end: cutEnd }]
    if (cutStart > segment.start) result.unshift({ ...segment, id: crypto.randomUUID(), end: cutStart, start: segment.start })
    if (cutEnd < segment.end) result.push({ ...segment, id: crypto.randomUUID(), start: cutEnd, end: segment.end })
    return result
  })
  // renderVideo ignores enabled segments 20 ms or less.
  return changed && result.some((segment) => segment.enabled && segment.end - segment.start > 0.02) ? result : null
}
