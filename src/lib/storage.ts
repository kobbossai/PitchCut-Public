import { openDB } from 'idb'
import type { Caption, Segment, SilenceSettings } from './video'
import type { SpeechAnalysis } from './analysis'

export type StoredClip = {
  id: string
  name: string
  file: File
  duration: number
  width: number
  height: number
  segments: Segment[]
  captions: Caption[]
  speed?: number
  settings: SilenceSettings
  analysis?: SpeechAnalysis
  origin?: 'imported' | 'montage-draft'
  updatedAt: number
}

const database = openDB('pitchcut-studio', 1, {
  upgrade(db) {
    db.createObjectStore('clips', { keyPath: 'id' })
  },
})

export async function saveClip(clip: StoredClip) {
  await (await database).put('clips', { ...clip, updatedAt: Date.now() })
}

export async function listClips() {
  return (await (await database).getAll('clips') as StoredClip[]).sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function deleteStoredClip(id: string) {
  await (await database).delete('clips', id)
}
