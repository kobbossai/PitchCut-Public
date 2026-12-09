import { useState } from 'react'
import type { SpeechWord } from '../lib/analysis'
import type { Segment } from '../lib/video'
import { editTranscriptRange, isTranscriptCut } from '../lib/word-edit'
import './TranscriptEditor.css'

export default function TranscriptEditor({ words, segments, busy, onEdit }: {
  words: SpeechWord[]
  segments: Segment[]
  busy: boolean
  onEdit: (segments: Segment[]) => void
}) {
  const [selection, setSelection] = useState<[number, number] | null>(null)
  const [notice, setNotice] = useState('')
  const selected = selection ? words.slice(Math.min(...selection), Math.max(...selection) + 1) : []
  const overlaps = (segment: Segment, start: number, end: number) => Math.min(segment.end, end) - Math.max(segment.start, start) > 0.0005
  const start = selected.length ? Math.min(...selected.map(word => word.start)) : 0
  const end = selected.length ? Math.max(...selected.map(word => word.end)) : 0
  const canCut = selected.length > 0 && segments.some(segment => segment.enabled && overlaps(segment, start, end))
  const canRestore = selected.length > 0 && segments.some(segment => isTranscriptCut(segment) && overlaps(segment, start, end))
  const apply = (mode: 'cut' | 'restore') => {
    const next = editTranscriptRange(segments, start, end, mode)
    if (!next) {
      setNotice(mode === 'cut' ? 'Leave at least one playable part of the clip.' : 'No transcript cut to restore here.')
      return
    }
    onEdit(next)
    setNotice(mode === 'cut' ? 'Selection cut. You can undo it or restore it here.' : 'Transcript cut restored. Other cuts stayed in place.')
    setSelection(null)
  }

  return <details className="pitchcut-transcript" data-testid="transcript-editor">
    <summary>Edit by word</summary>
    <p>Pick one word, or tap a second word to select everything between them. Caption text is edited separately.</p>
    <div className="pitchcut-transcript-words" role="group" aria-label="Transcript words">
      {words.map((word, index) => {
        const included = selection && index >= Math.min(...selection) && index <= Math.max(...selection)
        const wordCuts = segments.filter(segment => !segment.enabled && overlaps(segment, word.start, word.end))
        const cut = wordCuts.length > 0
        const status = wordCuts.some(isTranscriptCut) ? 'transcript cut' : cut ? 'other cut overlaps' : ''
        return <button key={index} type="button" aria-pressed={!!included}
          aria-label={word.text.trim() + (status ? ', ' + status : '')} title={status || undefined}
          className={cut ? 'pitchcut-word-cut' : undefined}
          disabled={busy} onClick={() => {
            setNotice('')
            setSelection(current => !current || current[0] !== current[1] ? [index, index] : current[0] === index ? null : [current[0], index])
          }}>{word.text}</button>
      })}
    </div>
    <div className="pitchcut-transcript-actions" role="group" aria-label="Transcript editing actions">
      <button type="button" className="button secondary" disabled={busy || !canCut} onClick={() => apply('cut')}>Cut selection</button>
      <button type="button" className="button secondary" disabled={busy || !canRestore} onClick={() => apply('restore')}>Restore selection</button>
      <button type="button" className="text-button" disabled={!selection} onClick={() => { setSelection(null); setNotice('') }}>Clear</button>
    </div>
    <p role="status">{notice || (selected.length ? selected.map(word => word.text).join(' ') : '')}</p>
  </details>
}
