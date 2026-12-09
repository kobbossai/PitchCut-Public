import { useState } from 'react'
import { Captions, Plus, RotateCcw, Scissors, Trash2, WandSparkles } from 'lucide-react'
import type { Caption, Segment } from '../lib/video'
import { totalDuration } from '../lib/video'
import type { StoredClip } from '../lib/storage'
import TranscriptEditor from './TranscriptEditor'

export default function SmartEditor({ active, busy, onUpdate, onTranscribe, onSmartEdit, onSegments }: {
  active: StoredClip & { url: string }
  busy: string
  onUpdate: (id: string, patch: Partial<StoredClip>) => void
  onTranscribe: (clip: StoredClip & { url: string }) => Promise<void>
  onSmartEdit: (clip: StoredClip & { url: string }) => Promise<void>
  onSegments: (id: string, segments: Segment[]) => void
}) {
  const [manualText, setManualText] = useState('')
  const analysis = active.analysis
  const updateCaption = (id: string, patch: Partial<Caption>) => onUpdate(active.id, { captions: active.captions.map((caption) => caption.id === id ? { ...caption, ...patch } : caption) })
  const addManual = () => {
    if (!manualText.trim()) return
    const caption: Caption = { id: crypto.randomUUID(), text: manualText.trim(), start: 0, end: totalDuration(active.segments) }
    onUpdate(active.id, { captions: [...active.captions, caption] }); setManualText('')
  }
  const restoreRetake = (start: number, end: number) => onSegments(active.id, active.segments.map((segment) => segment.kind === 'retake' && segment.start < end && segment.end > start ? { ...segment, enabled: true } : segment))

  return <div className="smart-editor">
    <div className="smart-actions">
      <button className="button secondary full" data-testid="generate-captions" disabled={!!busy} onClick={() => void onTranscribe(active)}><Captions size={17} />{active.captions.length ? 'Regenerate synced captions' : 'Generate synced captions'}</button>
      <button className="button primary full" data-testid="smart-edit" disabled={!!busy} onClick={() => void onSmartEdit(active).catch(() => undefined)}><WandSparkles size={17} />Smart clean-up</button>
    </div>
    <p className="smart-note">English speech is processed on this device. Automatic captions use the optional local speech model. Manual captions and Cut dead air work without it.</p>
    {analysis && <div className="analysis-summary"><span>{analysis.words.length} timed words</span><span>{analysis.retakes.length} retake suggestion{analysis.retakes.length === 1 ? '' : 's'}</span></div>}
    {analysis && analysis.words.length > 0 && <TranscriptEditor key={active.id + analysis.transcript} words={analysis.words} segments={active.segments} busy={!!busy} onEdit={(segments) => onSegments(active.id, segments)} />}
    {analysis?.retakes.map((take) => <div className="retake-card" key={take.id} data-testid="retake-suggestion">
      <div><Scissors size={15} /><strong>Recommended: {take.recommended.toLowerCase()} take</strong></div>
      <p>{take.text}</p><small>{Math.round(take.similarity * 100)}% wording match · pace-based recommendation</small>
      <button className="text-button" onClick={() => restoreRetake(take.removeStart, take.removeEnd)}><RotateCcw size={14} />Restore the other take</button>
    </div>)}
    <div className="caption-list" data-testid="caption-list">
      {active.captions.map((caption, index) => <div className="caption-editor" key={caption.id} data-testid="timed-caption">
        <div className="caption-editor-head"><strong>Caption {index + 1}</strong><button className="icon-button danger" aria-label={`Delete caption ${index + 1}`} onClick={() => onUpdate(active.id, { captions: active.captions.filter((item) => item.id !== caption.id) })}><Trash2 size={14} /></button></div>
        <label>Text<input aria-label={`Caption ${index + 1} text`} value={caption.text} onChange={(event) => updateCaption(caption.id, { text: event.target.value })} /></label>
        <div className="form-grid"><label>Start (seconds)<input aria-label={`Caption ${index + 1} start`} type="number" min="0" step="0.1" value={Number(caption.start.toFixed(2))} onChange={(event) => updateCaption(caption.id, { start: Math.max(0, Number(event.target.value)) })} /></label><label>End (seconds)<input aria-label={`Caption ${index + 1} end`} type="number" min="0.1" step="0.1" value={Number(caption.end.toFixed(2))} onChange={(event) => updateCaption(caption.id, { end: Math.max(0.1, Number(event.target.value)) })} /></label></div>
      </div>)}
    </div>
    <div className="caption-form manual-caption"><label htmlFor="manual-caption">Add a custom timed caption</label><div><input id="manual-caption" value={manualText} maxLength={90} placeholder="Your on-screen text" onChange={(event) => setManualText(event.target.value)} /><button className="icon-button accent" aria-label="Add custom caption" disabled={!manualText.trim()} onClick={addManual}><Plus size={17} /></button></div><small>Custom captions start at 0 and cover the current export. Edit their timing above after adding.</small></div>
  </div>
}
