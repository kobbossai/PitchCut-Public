import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import type { StoredClip } from './storage'
import { safePlaybackSpeed } from './video'
import { readCloneDraft, type CloneDraft, type CloneMedia } from './clone-storage'

type ManifestClip = Omit<StoredClip, 'file' | 'id'> & { archivePath: string; mime?: string }
type ArchiveCloneMedia = Omit<CloneMedia, 'file'> & { name: string; mime?: string; archivePath: string }
type ArchiveClone = Omit<CloneDraft, 'reference' | 'ownClips'> & { reference: ArchiveCloneMedia | null; ownClips: ArchiveCloneMedia[] }
type Manifest = { format: 'pitchcut-backup'; version: 1; createdAt: string; clips: ManifestClip[]; clone?: ArchiveClone }

const safeType = (name: string, mime?: string) => {
  if (mime && /^video\/[a-z0-9.+-]+(?:;.*)?$/i.test(mime)) return mime
  if (/\.webm$/i.test(name)) return 'video/webm'
  if (/\.mov$/i.test(name)) return 'video/quicktime'
  return 'video/mp4'
}

export async function downloadProjectBackup(clips: StoredClip[]) {
  const clone = await readCloneDraft()
  const hasClone = Boolean(clone && (clone.reference || clone.ownClips.length))
  if (!clips.length && !hasClone) throw new Error('Import a Studio clip or start a Clone draft before creating a backup.')
  const entries: Record<string, Uint8Array> = {}
  const manifest: Manifest = { format: 'pitchcut-backup', version: 1, createdAt: new Date().toISOString(), clips: [] }
  for (const [index, clip] of clips.entries()) {
    const archivePath = `media/${index}-${clip.name.replace(/[^a-zA-Z0-9._-]/g, '-')}`
    entries[archivePath] = new Uint8Array(await clip.file.arrayBuffer())
    const project: Omit<StoredClip, 'file' | 'id'> = {
      name: clip.name, duration: clip.duration, width: clip.width, height: clip.height,
      segments: clip.segments, captions: clip.captions, settings: clip.settings,
      analysis: clip.analysis, speed: safePlaybackSpeed(clip.speed), origin: clip.origin, updatedAt: clip.updatedAt,
    }
    manifest.clips.push({ ...project, archivePath, mime: clip.file.type })
  }
  if (clone && hasClone) {
    const addMedia = async ({ file, ...media }: CloneMedia, key: string): Promise<ArchiveCloneMedia> => {
      const archivePath = `clone/${key}`
      entries[archivePath] = new Uint8Array(await file.arrayBuffer())
      return { ...media, name: file.name, mime: file.type, archivePath }
    }
    manifest.clone = {
      ...clone,
      reference: clone.reference ? await addMedia(clone.reference, 'reference') : null,
      ownClips: await Promise.all(clone.ownClips.map((media, index) => addMedia(media, `own-${index}`))),
    }
  }
  entries['project.json'] = strToU8(JSON.stringify(manifest, null, 2))
  const bytes = zipSync(entries, { level: 0 })
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/zip' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `pitchcut-backup-${new Date().toISOString().slice(0, 10)}.zip`
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export async function readProjectBackup(file: File): Promise<{ clips: StoredClip[]; clone?: CloneDraft }> {
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()))
  if (!entries['project.json']) throw new Error('This is not a PitchCut backup: project.json is missing.')
  const manifest = JSON.parse(strFromU8(entries['project.json'])) as Manifest
  if (manifest.format !== 'pitchcut-backup' || manifest.version !== 1 || !Array.isArray(manifest.clips)) throw new Error('This backup version is not supported.')
  const clips = manifest.clips.map((clip): StoredClip => {
    const bytes = entries[clip.archivePath]
    if (!bytes) throw new Error(`Backup media is missing for ${clip.name}.`)
    return {
      name: clip.name, duration: clip.duration, width: clip.width, height: clip.height,
      segments: clip.segments, captions: clip.captions, settings: clip.settings, analysis: clip.analysis, speed: safePlaybackSpeed(clip.speed),
      id: crypto.randomUUID(), updatedAt: Date.now(), origin: clip.origin === 'montage-draft' ? 'montage-draft' : 'imported',
      file: new File([bytes.buffer as ArrayBuffer], clip.name, { type: safeType(clip.name, clip.mime) }),
    }
  })
  let clone: CloneDraft | undefined
  if (manifest.clone) {
    const saved = manifest.clone
    if (!Array.isArray(saved.ownClips) || !Array.isArray(saved.sections) || !Number.isFinite(saved.guide?.hook) || !Number.isFinite(saved.guide?.ending)) {
      throw new Error('This Clone draft backup is incomplete.')
    }
    const readMedia = ({ name, mime, archivePath, ...media }: ArchiveCloneMedia): CloneMedia => {
      const bytes = entries[archivePath]
      if (!name || !bytes) throw new Error('Clone backup is missing a source clip.')
      return { ...media, file: new File([bytes.buffer as ArrayBuffer], name, { type: safeType(name, mime) }) }
    }
    clone = { ...saved, reference: saved.reference ? readMedia(saved.reference) : null, ownClips: saved.ownClips.map(readMedia) }
  }
  return { clips, clone }
}
