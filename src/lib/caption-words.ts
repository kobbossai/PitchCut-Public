
import type { Caption } from './video'
import type { SpeechWord } from './analysis'

export function groupSpeechWords(words: SpeechWord[]): SpeechWord[][] {
  const groups: SpeechWord[][] = []
  let group: SpeechWord[] = []
  for (const word of words) {
    const previous = group.at(-1)
    if (group.length && (group.length >= 5 || word.start - group[0].start >= 2.5 || (previous && word.start - previous.end > 0.45))) {
      groups.push(group); group = []
    }
    group.push(word)
  }
  if (group.length) groups.push(group)
  return groups
}

export function speechCaptionText(words: SpeechWord[]) {
  return words.map((word) => word.text).join(' ').replace(/\s+([,.!?;:])/g, '$1')
}

type Range = { start: number; end: number }
const key = (start: number, end: number, text: string) => JSON.stringify([start, end, text])

// Rebuild only an unmodified generated line for export. Authored text/timing is never overwritten.
export function captionsAfterTranscriptCuts(captions: Caption[], words: SpeechWord[], transcriptCuts: Range[]): Caption[] {
  if (!transcriptCuts.length || !words.length) return captions
  const generated = new Map(groupSpeechWords(words).map(group => [key(group[0].start, group.at(-1)!.end, speechCaptionText(group)), group]))
  return captions.flatMap(caption => {
    if (caption.timing !== 'source') return [caption]
    const group = generated.get(key(caption.start, caption.end, caption.text))
    if (!group) return [caption]
    const retained = group.filter(word => !transcriptCuts.some(cut => {
      const middle = (word.start + word.end) / 2
      return middle >= cut.start && middle < cut.end
    }))
    if (retained.length === group.length) return [caption]
    return retained.length ? [{ ...caption, text: speechCaptionText(retained), start: retained[0].start, end: retained.at(-1)!.end }] : []
  })
}
