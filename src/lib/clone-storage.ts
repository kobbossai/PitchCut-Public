import { openDB } from 'idb'
import type { ReferenceStructure } from './analysis'
import type { DraftSection } from './video'

export type CloneMedia = { id: string; file: File; duration: number; width: number; height: number }
export type CloneDraft = {
  reference: CloneMedia | null
  referenceAnalysis: ReferenceStructure | null
  ownClips: CloneMedia[]
  guide: { hook: number; ending: number }
  sections: Array<Omit<DraftSection, 'source'> & { sourceId: string }>
  selectedId: string | null
}

let connection: ReturnType<typeof openDB> | undefined
function db() {
  if (!connection) connection = openDB('pitchcut-clone', 1, { upgrade: store => store.createObjectStore('drafts') })
    .catch(error => { connection = undefined; throw error })
  return connection
}
export async function readCloneDraft(): Promise<CloneDraft | undefined> {
  return (await db()).get('drafts', 'current')
}
export async function saveCloneDraft(draft: CloneDraft): Promise<void> {
  await (await db()).put('drafts', draft, 'current')
}
